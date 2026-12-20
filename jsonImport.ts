import { BACKUP_FORMAT, db, directionDocId, uid, type BackupData, type Book, type Character, type InfoCard, type SDate, type TimelineEvent } from './db';
import { absDay, daysInMonth, formatDate, monthNames } from './calendar';
import { sectionLabel, type Section } from './outline';
import { assignSids, markdownToDoc, type J } from './convert';
import { COLORS } from './CharactersTab';

export const IMPORT_FORMAT = 'storybook-import-v1';
export type Mode = 'merge' | 'replace' | 'skip';
type Raw = Record<string, unknown>;

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o: Raw, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/* ---------- tolerant parsing ---------- */
export function parseLoose(input: string): { data?: unknown; error?: string } {
  let t = input.replace(/^\uFEFF/, '').trim();
  if (!t) return { error: 'Nothing to import — the text is empty.' };
  const fence = t.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  if (!/^[[{]/.test(t)) {
    const a = t.search(/[[{]/);
    const b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    if (a >= 0 && b > a) t = t.slice(a, b + 1);
  }
  const attempt = (s: string) => { try { return { data: JSON.parse(s) as unknown }; } catch (e) { return { err: e as Error }; } };
  const first = attempt(t);
  if (!('err' in first)) return { data: first.data };
  const cleaned = t.replace(/,(\s*[}\]])/g, '$1').replace(/[“”]/g, (q) => (q === '“' || q === '”' ? '"' : q));
  const second = attempt(cleaned);
  if (!('err' in second)) return { data: second.data };
  const msg = first.err?.message ?? 'Invalid JSON';
  let where = '';
  const lc = msg.match(/line (\d+) column (\d+)/i);
  const pos = msg.match(/position (\d+)/i);
  if (lc) where = ` (line ${lc[1]}, column ${lc[2]})`;
  else if (pos) {
    const before = t.slice(0, Number(pos[1]));
    const line = before.split('\n').length;
    where = ` (line ${line}, column ${before.length - before.lastIndexOf('\n')})`;
  }
  return { error: `This is not valid JSON${where}. Nothing was imported.\n${msg}` };
}

/* ---------- coercion helpers ---------- */
function str(v: unknown, field: string, warn: string[]): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  warn.push(`"${field}" should be text — ignored.`);
  return undefined;
}
function list(v: unknown, field: string, warn: string[]): string[] | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return v.split(/[,،]/).map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(v)) {
    const out = v.filter((x) => typeof x === 'string' || typeof x === 'number').map((x) => String(x).trim()).filter(Boolean);
    if (out.length !== v.length) warn.push(`Some "${field}" items were not text and were dropped.`);
    return out;
  }
  warn.push(`"${field}" should be a list — ignored.`);
  return undefined;
}
const uniqCI = (a: string[]) => a.filter((x, i) => a.findIndex((y) => norm(y) === norm(x)) === i);

export function parseDate(v: unknown, book: Book): { date?: SDate; error?: string } {
  if (v === undefined || v === null || v === '') return { error: 'date is missing' };
  let y: number | undefined, m: number | undefined, d: number | undefined;
  if (typeof v === 'number') y = v;
  else if (typeof v === 'string') {
    const r = v.trim().match(/^(-?\d+)(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/);
    if (!r) return { error: `date "${v}" is not in the form YYYY, YYYY-MM or YYYY-MM-DD` };
    y = Number(r[1]); m = r[2] ? Number(r[2]) : undefined; d = r[3] ? Number(r[3]) : undefined;
  } else if (isObj(v)) {
    const num = (x: unknown) => (x === undefined || x === null || x === '' ? undefined : Number(x));
    y = num(v.y ?? v.year); m = num(v.m ?? v.month); d = num(v.d ?? v.day);
  } else return { error: 'date must be an object like {"y":1453,"m":5,"d":29}' };
  if (y === undefined || !Number.isInteger(y)) return { error: 'date.y (year) must be a whole number' };
  const months = book.calendar.type === 'gregorian' ? 12 : book.calendar.months.length;
  if (m !== undefined && (!Number.isInteger(m) || m < 1 || m > months)) return { error: `month ${m} does not exist (this calendar has ${months} months)` };
  if (d !== undefined) {
    if (m === undefined) return { error: 'a day was given without a month' };
    const max = daysInMonth(book.calendar, y, m);
    if (!Number.isInteger(d) || d < 1 || d > max) return { error: `day ${d} does not exist in ${monthNames(book.calendar)[m - 1]} (${max} days)` };
  }
  return { date: { y, ...(m ? { m } : {}), ...(d ? { d } : {}) } };
}

function sectionResolver(outline: Section[]) {
  return (ref: unknown): { sid?: string; error?: string } => {
    if (ref === undefined || ref === null || ref === '') return {};
    if (typeof ref !== 'string') return { error: 'section reference should be text' };
    const r = norm(ref);
    const bySid = outline.find((s) => s.sid === ref);
    if (bySid) return { sid: bySid.sid };
    const hit = outline.find((s) => norm(sectionLabel(s)) === r || norm(`${s.role} ${s.index}`) === r || (s.title && norm(s.title) === r));
    return hit ? { sid: hit.sid } : { error: `section "${ref}" was not found in the story` };
  };
}

function textToDoc(s: string): J {
  const paras = s.split(/\n+/).map((t) => t.trim()).filter(Boolean);
  return { type: 'doc', content: paras.length ? paras.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) : [{ type: 'paragraph' }] };
}
const docHasText = (d: unknown) => JSON.stringify(d ?? '').includes('"text"');

/* ---------- plan ---------- */
export interface CharIn { id?: string; name: string; aliases: string[]; role?: string; traits?: string[]; visual?: string; bio?: string; color?: string; linksEnabled?: boolean; relations?: { with: string; type: string }[] }
export interface CharPlan { key: string; newId: string; data: CharIn; present: Set<string>; match: Character | null; matchedBy: 'id' | 'name' | 'alias' | null; conflict: string[]; mode: Mode; issues: string[]; relations: { targetId: string; type: string }[] }
export interface EventPlan { key: string; data: { id?: string; title: string; date: SDate; description?: string; sid?: string | null; color?: string }; present: Set<string>; match: TimelineEvent | null; mode: Mode; issues: string[] }
export interface TimePlan { key: string; sid: string; label: string; date: SDate; existing: SDate | null; mode: Mode }
export interface CardPlan { key: string; id?: string; title: string; content?: J; present: Set<string>; match: InfoCard | null; mode: Mode; children: CardPlan[]; issues: string[] }
export interface DirPlan { text: string; sid: string | null }
export interface Plan {
  source: 'import' | 'backup';
  characters: CharPlan[];
  events: EventPlan[];
  times: TimePlan[];
  cards: CardPlan[];
  direction: DirPlan[];
  story: J | null;
  storyMode: 'ignore' | 'append' | 'replace';
  errors: string[];
  warnings: string[];
}

export interface Ctx { book: Book; outline: Section[]; chars: Character[]; events: TimelineEvent[]; cards: InfoCard[] }

/** Converts a full backup into the import shape (ids kept so re-importing updates the same records). */
function backupToImport(b: BackupData, warnings: string[]): Raw {
  const names = new Map(b.characters.map((c) => [c.id, c.name]));
  const byParent = (p: string | null): Raw[] => b.infoCards
    .filter((c) => (c.parentId ?? null) === p).sort((x, y) => x.order - y.order)
    .map((c) => ({ id: c.id, title: c.title, content: c.content ?? undefined, children: byParent(c.id) }));
  if (docHasText(b.direction)) warnings.push('Direction notes from a backup are not merged. To get them, restore the backup as a new storybook from the library.');
  return {
    characters: b.characters.map((c) => ({ ...c, relations: c.relations.filter((r) => names.has(r.targetId)).map((r) => ({ with: names.get(r.targetId), type: r.type })) })),
    events: b.events.map((e) => ({ id: e.id, title: e.title, date: e.date, description: e.description, linkedSection: e.linkedSid ?? undefined, color: e.color })),
    chapterTimes: Object.entries(b.book.sectionTimes ?? {}).map(([sid, date]) => ({ section: sid, date })),
    infoCards: byParent(null),
    story: b.story ?? undefined,
  };
}

const KNOWN = ['format', 'characters', 'events', 'chapterTimes', 'infoCards', 'direction', 'story'];

export async function buildPlan(data: unknown, ctx: Ctx): Promise<Plan> {
  const plan: Plan = { source: 'import', characters: [], events: [], times: [], cards: [], direction: [], story: null, storyMode: 'ignore', errors: [], warnings: [] };
  let root: Raw;
  if (Array.isArray(data)) {
    if (data.every((x) => isObj(x) && 'name' in x)) root = { characters: data };
    else if (data.every((x) => isObj(x) && 'title' in x && 'date' in x)) root = { events: data };
    else { plan.errors.push('A list was given, but its items are neither characters (with "name") nor events (with "title" and "date").'); return plan; }
  } else if (isObj(data)) {
    if (data.format === BACKUP_FORMAT) { plan.source = 'backup'; root = backupToImport(data as unknown as BackupData, plan.warnings); }
    else if (data.format !== undefined && data.format !== IMPORT_FORMAT) { plan.errors.push(`Unknown format "${String(data.format)}". Expected "${IMPORT_FORMAT}". Nothing was imported.`); return plan; }
    else if ('name' in data && !KNOWN.some((k) => k !== 'format' && k in data)) root = { characters: [data] };
    else {
      root = data;
      if (data.format === undefined) plan.warnings.push(`No "format" field — read as ${IMPORT_FORMAT}.`);
      for (const k of Object.keys(data)) if (!KNOWN.includes(k)) plan.warnings.push(`Unknown field "${k}" was ignored.`);
    }
  } else { plan.errors.push('The JSON must be an object or a list.'); return plan; }

  const resolveSection = sectionResolver(ctx.outline);

  /* characters */
  if (root.characters !== undefined) {
    if (!Array.isArray(root.characters)) plan.errors.push('"characters" must be a list.');
    else {
      const byNorm = new Map<string, CharPlan>();
      root.characters.forEach((raw, i) => {
        const key = `c${i}`;
        if (!isObj(raw)) { plan.errors.push(`Character #${i + 1}: not an object — skipped.`); return; }
        const issues: string[] = [];
        const name = str(raw.name, 'name', issues);
        if (!name) { plan.errors.push(`Character #${i + 1}: "name" is missing — skipped.`); return; }
        const present = new Set(Object.keys(raw));
        const data: CharIn = {
          id: typeof raw.id === 'string' ? raw.id : undefined,
          name,
          aliases: list(raw.aliases ?? raw.alternativeNames, 'aliases', issues) ?? [],
          role: str(raw.role, 'role', issues),
          traits: list(raw.traits, 'traits', issues),
          visual: str(raw.visual ?? raw.appearance, 'visual', issues),
          bio: str(raw.bio ?? raw.description, 'bio', issues),
          color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : undefined,
          linksEnabled: typeof raw.linksEnabled === 'boolean' ? raw.linksEnabled : undefined,
        };
        if (raw.appearance !== undefined) present.add('visual');
        if (raw.description !== undefined) present.add('bio');
        if (raw.alternativeNames !== undefined) present.add('aliases');
        if (raw.relations !== undefined) {
          if (!Array.isArray(raw.relations)) issues.push('"relations" should be a list — ignored.');
          else data.relations = raw.relations.flatMap((r) => {
            if (!isObj(r)) { issues.push('A relation was not an object — dropped.'); return []; }
            const w = str(r.with ?? r.name ?? r.target, 'relations.with', issues);
            if (!w) { issues.push('A relation has no "with" — dropped.'); return []; }
            return [{ with: w, type: str(r.type, 'relations.type', issues) ?? '' }];
          });
        }
        const dup = byNorm.get(norm(name));
        if (dup) {
          const d = dup.data;
          d.aliases = uniqCI([...d.aliases, ...data.aliases]);
          d.traits = data.traits ? uniqCI([...(d.traits ?? []), ...data.traits]) : d.traits;
          d.role ||= data.role; d.visual ||= data.visual; d.bio ||= data.bio;
          d.relations = [...(d.relations ?? []), ...(data.relations ?? [])];
          data.relations && dup.present.add('relations');
          present.forEach((k) => dup.present.add(k));
          plan.warnings.push(`"${name}" appears twice in the file — combined into one.`);
          return;
        }
        // match an existing character: id → name → alias
        let match: Character | null = null;
        let matchedBy: CharPlan['matchedBy'] = null;
        const conflict: string[] = [];
        if (data.id) { match = ctx.chars.find((c) => c.id === data.id) ?? null; if (match) matchedBy = 'id'; }
        if (!match) {
          const cands = ctx.chars.filter((c) => norm(c.name) === norm(name) || c.aliases.some((a) => norm(a) === norm(name)));
          if (cands.length === 1) { match = cands[0]; matchedBy = norm(cands[0].name) === norm(name) ? 'name' : 'alias'; }
          else if (cands.length > 1) conflict.push(...cands.map((c) => c.name));
        }
        const p: CharPlan = { key, newId: data.id && !ctx.chars.some((c) => c.id === data.id) ? data.id : uid(), data, present, match, matchedBy, conflict, mode: conflict.length ? 'skip' : 'merge', issues, relations: [] };
        byNorm.set(norm(name), p);
        plan.characters.push(p);
      });
      // relations: resolve names against existing + incoming characters
      const index = new Map<string, string>();
      for (const c of ctx.chars) for (const n of [c.name, ...c.aliases]) if (!index.has(norm(n))) index.set(norm(n), c.id);
      for (const p of plan.characters) {
        const id = p.match?.id ?? p.newId;
        for (const n of [p.data.name, ...p.data.aliases]) if (!index.has(norm(n))) index.set(norm(n), id);
      }
      for (const p of plan.characters) {
        const self = p.match?.id ?? p.newId;
        const seen = new Set<string>();
        for (const r of p.data.relations ?? []) {
          const t = index.get(norm(r.with));
          if (!t) { p.issues.push(`Relation to "${r.with}" dropped — no such character.`); continue; }
          if (t === self) { p.issues.push('A relation to itself was dropped.'); continue; }
          const k = t + '|' + norm(r.type);
          if (seen.has(k)) continue;
          seen.add(k);
          p.relations.push({ targetId: t, type: r.type });
        }
      }
    }
  }

  /* events */
  if (root.events !== undefined) {
    if (!Array.isArray(root.events)) plan.errors.push('"events" must be a list.');
    else root.events.forEach((raw, i) => {
      if (!isObj(raw)) { plan.errors.push(`Event #${i + 1}: not an object — skipped.`); return; }
      const issues: string[] = [];
      const title = str(raw.title, 'title', issues);
      if (!title) { plan.errors.push(`Event #${i + 1}: "title" is missing — skipped.`); return; }
      const dt = parseDate(raw.date, ctx.book);
      if (!dt.date) { plan.errors.push(`Event "${title}": ${dt.error} — skipped.`); return; }
      const sec = resolveSection(raw.linkedSection ?? raw.section);
      if (sec.error) issues.push(`Link dropped: ${sec.error}.`);
      const present = new Set(Object.keys(raw));
      if (raw.section !== undefined) present.add('linkedSection');
      const data = { id: typeof raw.id === 'string' ? raw.id : undefined, title, date: dt.date, description: str(raw.description, 'description', issues), sid: sec.sid ?? null, color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : undefined };
      const a = absDay(ctx.book.calendar, dt.date);
      const match = (data.id && ctx.events.find((e) => e.id === data.id)) || ctx.events.find((e) => norm(e.title) === norm(title) && absDay(ctx.book.calendar, e.date) === a) || null;
      plan.events.push({ key: `e${i}`, data, present, match, mode: 'merge', issues });
    });
  }

  /* chapter times */
  if (root.chapterTimes !== undefined) {
    if (!Array.isArray(root.chapterTimes)) plan.errors.push('"chapterTimes" must be a list.');
    else root.chapterTimes.forEach((raw, i) => {
      if (!isObj(raw)) { plan.errors.push(`Chapter time #${i + 1}: not an object — skipped.`); return; }
      const sec = resolveSection(raw.section);
      if (!sec.sid) { plan.warnings.push(`Chapter time #${i + 1}: ${sec.error ?? 'no "section" given'} — skipped.`); return; }
      const dt = parseDate(raw.date, ctx.book);
      if (!dt.date) { plan.errors.push(`Chapter time #${i + 1}: ${dt.error} — skipped.`); return; }
      const s = ctx.outline.find((x) => x.sid === sec.sid)!;
      plan.times.push({ key: `t${i}`, sid: sec.sid, label: sectionLabel(s), date: dt.date, existing: ctx.book.sectionTimes[sec.sid] ?? null, mode: 'merge' });
    });
  }

  /* info cards */
  if (root.infoCards !== undefined) {
    if (!Array.isArray(root.infoCards)) plan.errors.push('"infoCards" must be a list.');
    else {
      let n = 0;
      const walk = (items: unknown[], parent: InfoCard | null, parentIsNew: boolean): CardPlan[] => items.flatMap((raw) => {
        const key = `i${n++}`;
        if (!isObj(raw)) { plan.errors.push('An info card was not an object — skipped.'); return []; }
        const issues: string[] = [];
        const title = str(raw.title, 'title', issues);
        if (!title) { plan.errors.push('An info card has no "title" — skipped with its nested cards.'); return []; }
        let content: J | undefined;
        if (typeof raw.content === 'string') content = textToDoc(raw.content);
        else if (isObj(raw.content) && raw.content.type === 'doc') content = raw.content as unknown as J;
        else if (raw.content !== undefined && raw.content !== null) issues.push('"content" should be text — ignored.');
        const id = typeof raw.id === 'string' ? raw.id : undefined;
        const match = parentIsNew ? null
          : (id && ctx.cards.find((c) => c.id === id)) || ctx.cards.find((c) => (c.parentId ?? null) === (parent?.id ?? null) && norm(c.title) === norm(title)) || null;
        const kids = raw.children === undefined ? [] : Array.isArray(raw.children) ? raw.children : (issues.push('"children" should be a list — ignored.'), []);
        const present = new Set(Object.keys(raw));
        return [{ key, id, title, content, present, match, mode: 'merge' as Mode, issues, children: walk(kids, match, !match) }];
      });
      plan.cards = walk(root.infoCards, null, false);
    }
  }

  /* direction */
  if (root.direction !== undefined) {
    const items = Array.isArray(root.direction) ? root.direction : [root.direction];
    items.forEach((raw, i) => {
      const text = typeof raw === 'string' ? raw : isObj(raw) ? str(raw.text, 'text', plan.warnings) : undefined;
      if (!text) { plan.warnings.push(`Direction note #${i + 1} has no text — skipped.`); return; }
      const sec = isObj(raw) ? resolveSection(raw.linkedSection ?? raw.section) : {};
      if (sec.error) plan.warnings.push(`Direction note #${i + 1}: ${sec.error} — added without a link.`);
      plan.direction.push({ text, sid: sec.sid ?? null });
    });
  }

  /* story */
  if (root.story !== undefined && root.story !== null && root.story !== '') {
    if (typeof root.story === 'string') plan.story = await markdownToDoc(root.story);
    else if (isObj(root.story) && root.story.type === 'doc') plan.story = root.story as unknown as J;
    else plan.warnings.push('"story" should be Markdown text — ignored.');
  }

  if (!plan.characters.length && !plan.events.length && !plan.times.length && !plan.cards.length && !plan.direction.length && !plan.story && !plan.errors.length)
    plan.errors.push('Nothing to import was found in this JSON.');
  return plan;
}

export const planCount = (p: Plan) => {
  const cards = (l: CardPlan[]): number => l.reduce((s, c) => s + (c.mode === 'skip' ? 0 : 1 + cards(c.children)), 0);
  return p.characters.filter((c) => c.mode !== 'skip').length + p.events.filter((e) => e.mode !== 'skip').length
    + p.times.filter((t) => t.mode === 'replace' || !t.existing).length + cards(p.cards) + p.direction.length + (p.story && p.storyMode !== 'ignore' ? 1 : 0);
};

/* ---------- apply (everything except the story text) ---------- */
export async function applyPlan(plan: Plan, ctx: Ctx) {
  const now = Date.now();
  const { book } = ctx;
  await db.transaction('rw', [db.books, db.docs, db.characters, db.events, db.infoCards], async () => {
    // characters
    let order = (ctx.chars.reduce((m, c) => Math.max(m, c.order), 0)) + 1;
    for (const p of plan.characters) {
      if (p.mode === 'skip') continue;
      const d = p.data;
      if (!p.match) {
        await db.characters.add({
          id: p.newId, bookId: book.id, name: d.name, aliases: uniqCI(d.aliases.filter((a) => norm(a) !== norm(d.name))),
          role: d.role ?? '', visual: d.visual ?? '', traits: uniqCI(d.traits ?? []), bio: d.bio ?? '',
          relations: p.relations, linksEnabled: d.linksEnabled ?? true,
          color: d.color ?? COLORS[(ctx.chars.length + order) % COLORS.length], order: order++, updatedAt: now,
        });
        continue;
      }
      const c: Character = { ...p.match };
      if (p.mode === 'merge') {
        c.role ||= d.role ?? ''; c.visual ||= d.visual ?? ''; c.bio ||= d.bio ?? '';
        c.aliases = uniqCI([...c.aliases, ...d.aliases, ...(norm(d.name) !== norm(c.name) ? [d.name] : [])]);
        c.traits = uniqCI([...c.traits, ...(d.traits ?? [])]);
        const seen = new Set(c.relations.map((r) => r.targetId + '|' + norm(r.type)));
        for (const r of p.relations) if (!seen.has(r.targetId + '|' + norm(r.type))) c.relations = [...c.relations, r];
      } else {
        const pr = p.present;
        if (p.matchedBy === 'id' && pr.has('name')) c.name = d.name;
        if (pr.has('role')) c.role = d.role ?? '';
        if (pr.has('visual')) c.visual = d.visual ?? '';
        if (pr.has('bio')) c.bio = d.bio ?? '';
        if (pr.has('aliases')) c.aliases = uniqCI(d.aliases);
        if (pr.has('traits')) c.traits = uniqCI(d.traits ?? []);
        if (pr.has('color') && d.color) c.color = d.color;
        if (pr.has('linksEnabled') && d.linksEnabled !== undefined) c.linksEnabled = d.linksEnabled;
        if (pr.has('relations')) c.relations = p.relations;
      }
      c.updatedAt = now;
      await db.characters.put(c);
    }
    // events
    let eo = now;
    for (const p of plan.events) {
      if (p.mode === 'skip') continue;
      const d = p.data;
      if (!p.match) {
        await db.events.add({ id: d.id && !ctx.events.some((e) => e.id === d.id) ? d.id : uid(), bookId: book.id, title: d.title, description: d.description ?? '', date: d.date, linkedSid: d.sid ?? null, color: d.color ?? COLORS[3], order: eo++, updatedAt: now });
        continue;
      }
      const e: TimelineEvent = { ...p.match };
      if (p.mode === 'merge') { e.description ||= d.description ?? ''; e.linkedSid ??= d.sid ?? null; }
      else {
        if (p.present.has('title')) e.title = d.title;
        if (p.present.has('date')) e.date = d.date;
        if (p.present.has('description')) e.description = d.description ?? '';
        if (p.present.has('linkedSection')) e.linkedSid = d.sid ?? null;
        if (p.present.has('color') && d.color) e.color = d.color;
      }
      e.updatedAt = now;
      await db.events.put(e);
    }
    // chapter times
    if (plan.times.length) {
      const cur = (await db.books.get(book.id))!;
      const st = { ...cur.sectionTimes };
      for (const t of plan.times) if (t.mode === 'replace' || (t.mode === 'merge' && !st[t.sid])) st[t.sid] = t.date;
      await db.books.update(book.id, { sectionTimes: st });
    }
    // info cards
    const writeCards = async (items: CardPlan[], parentId: string | null) => {
      const sib = await db.infoCards.where('bookId').equals(book.id).filter((c) => (c.parentId ?? null) === parentId).toArray();
      let o = sib.reduce((m, c) => Math.max(m, c.order), 0) + 1;
      for (const p of items) {
        if (p.mode === 'skip') continue;
        let id: string;
        if (!p.match) {
          id = p.id && !ctx.cards.some((c) => c.id === p.id) ? p.id : uid();
          await db.infoCards.add({ id, bookId: book.id, parentId, title: p.title, content: p.content ?? null, order: o++, updatedAt: now });
        } else {
          id = p.match.id;
          const c: InfoCard = { ...p.match };
          if (p.mode === 'merge') { if (!docHasText(c.content) && p.content) c.content = p.content; }
          else { if (p.present.has('title')) c.title = p.title; if (p.present.has('content')) c.content = p.content ?? null; }
          c.updatedAt = now;
          await db.infoCards.put(c);
        }
        await writeCards(p.children, id);
      }
    };
    await writeCards(plan.cards, null);
    // direction notes
    if (plan.direction.length) {
      const row = await db.docs.get(directionDocId(book.id));
      const cur = (row?.content as J | null) ?? { type: 'doc', content: [] };
      const existing = (cur.content ?? []).filter((n, _i, a) => !(a.length === 1 && n.type === 'paragraph' && !n.content?.length));
      const add: J[] = plan.direction.map((d) => ({ type: 'paragraph', attrs: d.sid ? { linkSid: d.sid } : {}, content: [{ type: 'text', text: d.text }] }));
      await db.docs.put({ id: directionDocId(book.id), bookId: book.id, content: { type: 'doc', content: [...existing, ...add] }, updatedAt: now });
    }
    await db.books.update(book.id, { updatedAt: now });
  });
}

export const prepareStory = (doc: J) => assignSids(JSON.parse(JSON.stringify(doc)));

/* ---------- prompt for an LLM ---------- */
export function buildPrompt(ctx: Ctx, o: { characters: boolean; sections: boolean }) {
  const { book } = ctx;
  const cal = book.calendar;
  const months = monthNames(cal);
  const calText = cal.type === 'gregorian'
    ? 'Gregorian calendar. Months 1–12.'
    : `Custom calendar${cal.era ? ` (era "${cal.era}")` : ''}. Months by number: ${cal.months.map((m, i) => `${i + 1} = ${m.name} (${m.days} days)`).join(', ')}.`;
  const exampleDate = cal.type === 'gregorian' ? { y: 1453, m: 5, d: 29 } : { y: 12, m: 1, d: 3 };
  const example = {
    format: IMPORT_FORMAT,
    characters: [{
      name: 'Main name', aliases: ['Nickname', 'Title'], role: 'Protagonist',
      traits: ['brave', 'stubborn'], visual: 'What they look like.', bio: 'Background and personality.',
      relations: [{ with: 'Other character name', type: 'brother of' }],
    }],
    events: [{ title: 'Event title', date: exampleDate, description: 'What happens.', linkedSection: 'Chapter 1' }],
    chapterTimes: [{ section: 'Chapter 2', date: { y: exampleDate.y + 1 } }],
    infoCards: [{ title: 'A country or institution', content: 'Plain text.', children: [{ title: 'A nested topic', content: 'Plain text.' }] }],
    direction: [{ text: 'An idea for where the story goes next.', linkedSection: 'Chapter 3' }],
  };
  const lines = [
    `Create JSON for my writing app "Storybook" from what we discussed about my story "${book.title}".`,
    'Reply with ONE JSON object only, inside a ```json code block, following this exact structure. Leave out any section or field you have no information for — never invent filler. Use the story language for all text values.',
    '',
    '```json',
    JSON.stringify(example, null, 2),
    '```',
    '',
    'Rules:',
    `- "format" must be exactly "${IMPORT_FORMAT}".`,
    '- characters: "name" is required. "aliases" = other names/spellings used in the text. "traits" = short words. "relations[].with" must be the name of a character (one in this JSON or one that already exists).',
    `- Dates: {"y": year, "m": month number, "d": day}. Only "y" is required; give "d" only together with "m". ${calText}`,
    '- events: "title" and "date" are required.',
    '- linkedSection / section: the exact title of a part/chapter/scene of my story, or a label like "Chapter 3". Leave it out if unsure.',
    '- infoCards: general world information (countries, institutions, systems, lore). Cards can be nested with "children".',
    '- direction: notes about future plot direction.',
    '- Optional "story": the story text itself as Markdown (# Part, ## Chapter …). Include it only if I ask for it.',
  ];
  if (o.characters && ctx.chars.length) {
    lines.push('', `Characters that already exist (reuse these exact names to update them, do not duplicate them): ${ctx.chars.map((c) => c.name + (c.aliases.length ? ` (also: ${c.aliases.join(', ')})` : '')).join('; ')}.`);
  }
  if (o.sections && ctx.outline.length) {
    lines.push('', `Sections of my story (use these for linkedSection / section): ${ctx.outline.map((s) => `"${sectionLabel(s)}"${book.sectionTimes[s.sid] ? ` [currently ${formatDate(cal, book.sectionTimes[s.sid])}]` : ''}`).join(', ')}.`);
  }
  if (cal.type === 'custom') lines.push('', `Month names for reference: ${months.join(', ')}.`);
  return lines.join('\n');
}
