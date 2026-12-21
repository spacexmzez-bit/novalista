// Storybook sync Worker — paste this whole file into the Cloudflare Worker editor (storybook-sync).
// Needs: D1 binding "DB", secret "SYNC_PASSCODE", text variable "ALLOWED_ORIGIN" (e.g. https://novalistaa.mazendev.com).
// Tables are created automatically on the first request. This file is NOT part of the website build.

const MAX_CHUNK_CHARS = 450000; // ≤ ~1.35 MB in UTF-8, safely below D1's 2 MB row limit
const KINDS = new Set(['main', 'hist', 'cover']);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

let ready = false;
async function init(db) {
  if (ready) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, title TEXT, category TEXT, updated_at INTEGER, rev TEXT, parts TEXT, bytes INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS chunks (book_id TEXT, rev TEXT, kind TEXT, idx INTEGER, data TEXT, PRIMARY KEY (book_id, rev, kind, idx))'),
  ]);
  ready = true;
}

const enc = new TextEncoder();
async function sameSecret(a, b) {
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

export default {
  async fetch(req, env) {
    const allowed = env.ALLOWED_ORIGIN || '';
    const cors = {
      'Access-Control-Allow-Origin': allowed,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    const fail = (status, error, extra = {}) => json({ error, ...extra }, status);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      if (!env.SYNC_PASSCODE) return fail(500, 'SYNC_PASSCODE is not set on the Worker');
      if (!env.DB) return fail(500, 'The D1 binding "DB" is missing');
      const origin = req.headers.get('Origin');
      if (origin && origin !== allowed) return fail(403, 'Origin not allowed');
      const auth = req.headers.get('Authorization') || '';
      if (!auth.startsWith('Bearer ') || !(await sameSecret(auth.slice(7), env.SYNC_PASSCODE))) return fail(401, 'Wrong passcode');

      const db = env.DB;
      await init(db);
      const url = new URL(req.url);
      const p = url.pathname.split('/').filter(Boolean);
      const m = req.method;

      // GET /ping
      if (m === 'GET' && p[0] === 'ping' && p.length === 1) return json({ ok: true });

      // GET /books  → [{ id, title, category, updatedAt, rev, bytes }]
      if (m === 'GET' && p[0] === 'books' && p.length === 1) {
        const { results } = await db.prepare('SELECT id, title, category, updated_at AS updatedAt, rev, bytes FROM books ORDER BY updated_at DESC').all();
        return json(results);
      }

      // GET /book/:id → manifest
      if (m === 'GET' && p[0] === 'book' && p.length === 2) {
        if (!ID_RE.test(p[1])) return fail(400, 'Bad id');
        const row = await db.prepare('SELECT id, title, category, updated_at AS updatedAt, rev, parts, bytes FROM books WHERE id = ?').bind(p[1]).first();
        if (!row) return fail(404, 'Not on the server');
        return json({ ...row, parts: JSON.parse(row.parts) });
      }

      // DELETE /book/:id
      if (m === 'DELETE' && p[0] === 'book' && p.length === 2) {
        if (!ID_RE.test(p[1])) return fail(400, 'Bad id');
        await db.batch([db.prepare('DELETE FROM chunks WHERE book_id = ?').bind(p[1]), db.prepare('DELETE FROM books WHERE id = ?').bind(p[1])]);
        return json({ ok: true });
      }

      // PUT /chunk/:id/:rev/:kind/:idx   (body = text)
      if (m === 'PUT' && p[0] === 'chunk' && p.length === 5) {
        const [, id, rev, kind, idxS] = p;
        const idx = Number(idxS);
        if (!ID_RE.test(id) || !ID_RE.test(rev) || !KINDS.has(kind) || !Number.isInteger(idx) || idx < 0 || idx > 999) return fail(400, 'Bad chunk address');
        const body = await req.text();
        if (body.length > MAX_CHUNK_CHARS) return fail(413, 'Chunk too large');
        await db.prepare('INSERT OR REPLACE INTO chunks (book_id, rev, kind, idx, data) VALUES (?, ?, ?, ?, ?)').bind(id, rev, kind, idx, body).run();
        return json({ ok: true });
      }

      // GET /chunk/:id/:rev/:kind/:idx
      if (m === 'GET' && p[0] === 'chunk' && p.length === 5) {
        const [, id, rev, kind, idxS] = p;
        const idx = Number(idxS);
        if (!ID_RE.test(id) || !ID_RE.test(rev) || !KINDS.has(kind) || !Number.isInteger(idx)) return fail(400, 'Bad chunk address');
        const row = await db.prepare('SELECT data FROM chunks WHERE book_id = ? AND rev = ? AND kind = ? AND idx = ?').bind(id, rev, kind, idx).first();
        if (!row) return fail(404, 'Chunk not found (the book changed while downloading)');
        return new Response(row.data, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
      }

      // POST /commit/:id  { rev, baseRev, force, title, category, updatedAt, parts:{main,hist,cover}, bytes }
      if (m === 'POST' && p[0] === 'commit' && p.length === 2) {
        const id = p[1];
        if (!ID_RE.test(id)) return fail(400, 'Bad id');
        const b = await req.json();
        if (!ID_RE.test(String(b.rev))) return fail(400, 'Bad revision');
        const cur = await db.prepare('SELECT rev FROM books WHERE id = ?').bind(id).first();
        const base = b.baseRev ?? null;
        if (cur && !b.force && cur.rev !== base) return fail(409, 'The server copy changed since your last sync', { rev: cur.rev });
        if (!cur && base && !b.force) return fail(409, 'The server copy was deleted since your last sync', { rev: null });
        const parts = { main: Number(b.parts?.main) || 0, hist: Number(b.parts?.hist) || 0, cover: Number(b.parts?.cover) || 0 };
        if (parts.main < 1) return fail(400, 'No story data');
        const { results } = await db.prepare('SELECT kind, COUNT(*) AS n FROM chunks WHERE book_id = ? AND rev = ? GROUP BY kind').bind(id, b.rev).all();
        const have = Object.fromEntries(results.map((r) => [r.kind, r.n]));
        for (const k of KINDS) if ((have[k] || 0) !== parts[k]) return fail(400, `Upload incomplete (${k}: ${have[k] || 0}/${parts[k]})`);
        await db.batch([
          db.prepare('INSERT OR REPLACE INTO books (id, title, category, updated_at, rev, parts, bytes) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .bind(id, String(b.title ?? '').slice(0, 300), String(b.category ?? '').slice(0, 200), Number(b.updatedAt) || Date.now(), b.rev, JSON.stringify(parts), Number(b.bytes) || 0),
          db.prepare('DELETE FROM chunks WHERE book_id = ? AND rev != ?').bind(id, b.rev),
        ]);
        return json({ ok: true, rev: b.rev });
      }

      return fail(404, 'Not found');
    } catch (e) {
      return fail(500, String((e && e.message) || e));
    }
  },
};
