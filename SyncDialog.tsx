import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import {
  clearConfig, computeRows, deleteRemote, getConfig, listRemote, pullBook, pushBook, setConfig, testConnection,
  type RemoteBook, type SyncConfig, type SyncKind, type SyncRow,
} from './sync';
import { Field, I, Modal } from './ui';

const LABEL: Record<SyncKind, string> = {
  synced: 'In sync',
  push: 'Changed here',
  pull: 'Newer on server',
  conflict: 'Changed on both',
  'local-only': 'Not on server',
  'remote-only': 'Only on server',
};
const BADGE: Record<SyncKind, string> = { synced: 'new', push: 'upd', pull: 'upd', conflict: 'bad', 'local-only': 'upd', 'remote-only': 'upd' };

const fmtSize = (n: number) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

export function SyncDialog({ currentBookId, runExclusive, onClose }: {
  currentBookId?: string;
  runExclusive?: (fn: () => Promise<void>) => Promise<void>;
  onClose: () => void;
}) {
  const [cfg, setCfg] = useState<SyncConfig | null | undefined>(undefined);
  const [url, setUrl] = useState('');
  const [pass, setPass] = useState('');
  const [remote, setRemote] = useState<RemoteBook[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);   // row id or 'list' / 'connect'
  const [progress, setProgress] = useState('');
  const [err, setErr] = useState('');
  const [armed, setArmed] = useState<string | null>(null); // 'pull:<id>' or 'delete:<id>' awaiting a second click
  const books = useLiveQuery(() => db.books.toArray(), [], []);
  const states = useLiveQuery(() => db.syncState.toArray(), [], []);

  const refresh = useCallback(async (c: SyncConfig) => {
    setBusy('list'); setErr('');
    try { setRemote(await listRemote(c)); } catch (e) { setErr((e as Error).message); setRemote(null); }
    finally { setBusy(null); }
  }, []);

  useEffect(() => {
    getConfig().then((c) => { setCfg(c); if (c) { setUrl(c.url); refresh(c); } });
  }, [refresh]);

  const connect = async () => {
    const c = { url: url.trim().replace(/\/+$/, ''), passcode: pass };
    if (!/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/i.test(c.url)) { setErr('The server address must start with https://'); return; }
    if (!c.passcode) { setErr('Enter the passcode.'); return; }
    setBusy('connect'); setErr('');
    try {
      await testConnection(c);
      await setConfig(c);
      setCfg(c); setPass('');
      await refresh(c);
    } catch (e) { setErr((e as Error).message); setBusy(null); }
  };
  const disconnect = async () => { await clearConfig(); setCfg(null); setRemote(null); setPass(''); setErr(''); };

  const rows: SyncRow[] = remote && books
    ? computeRows(books, remote, new Map((states ?? []).map((s) => [s.bookId, s])))
    : [];
  rows.sort((a, b) => (a.id === currentBookId ? -1 : b.id === currentBookId ? 1 : 0) || a.title.localeCompare(b.title));

  const act = async (row: SyncRow, what: 'push' | 'push-force' | 'pull' | 'delete') => {
    if (!cfg) return;
    setBusy(row.id); setErr(''); setArmed(null);
    try {
      if (what === 'push' || what === 'push-force') await pushBook(cfg, row.id, { force: what === 'push-force', onProgress: setProgress });
      else if (what === 'pull') {
        const run = () => pullBook(cfg, row.id, { onProgress: setProgress });
        if (row.id === currentBookId && runExclusive) await runExclusive(run); else await run();
      } else await deleteRemote(cfg, row.id);
      await refresh(cfg);
    } catch (e) {
      const se = e as Error & { status?: number };
      setErr(se.status === 409 ? 'The server copy changed since your last sync. Reload the list and choose which copy to keep.' : se.message);
      await refresh(cfg);
    } finally { setBusy(null); setProgress(''); }
  };

  const arm = (key: string, go: () => void) => (armed === key ? go() : setArmed(key));

  return (
    <Modal title="Sync" onClose={onClose} wide
      footer={<><span className="grow" />{cfg && <button className="btn ghost" onClick={() => cfg && refresh(cfg)} disabled={!!busy}>Refresh</button>}<button className="btn ghost" onClick={onClose}>Close</button></>}>
      {cfg === undefined ? <p className="muted">Loading…</p> : !cfg ? (
        <form onSubmit={(e) => { e.preventDefault(); connect(); }}>
          <p className="muted small">Connect to your own Cloudflare Worker to keep storybooks the same on all your devices. Sync only happens when you press a button here.</p>
          <Field label="Server address" hint="The Worker URL, e.g. https://storybook-sync.your-name.workers.dev">
            <input dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…workers.dev" autoComplete="off" />
          </Field>
          <Field label="Passcode" hint="The value of the SYNC_PASSCODE secret. It is stored on this device only.">
            <input dir="ltr" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" />
          </Field>
          <div className="row"><button type="submit" className="btn primary" disabled={busy === 'connect'}>{busy === 'connect' ? 'Connecting…' : 'Connect'}</button></div>
        </form>
      ) : (
        <>
          <div className="row wrap">
            <span className="muted small grow" dir="ltr">Connected to {cfg.url.replace(/^https:\/\//, '')}</span>
            <button className="btn ghost sm" onClick={disconnect}>Disconnect</button>
          </div>
          {busy === 'list' && !remote && <p className="muted">Contacting the server…</p>}
          {remote && !rows.length && <p className="muted">No storybooks yet.</p>}
          <ul className="sync-list">
            {rows.map((r) => {
              const mine = busy === r.id;
              const off = !!busy;
              return (
                <li key={r.id} className={'sync-row' + (r.id === currentBookId ? ' current' : '')}>
                  <div className="sync-main">
                    <b dir="auto" className="sync-title">{r.title}</b>
                    <span className={'badge-k ' + BADGE[r.kind]}>{LABEL[r.kind]}</span>
                    {r.id === currentBookId && <span className="muted small">open now</span>}
                    {r.remote && <span className="muted small">{fmtSize(r.remote.bytes)} on server</span>}
                  </div>
                  {mine && <div className="muted small">{progress || 'Working…'}</div>}
                  {!mine && (
                    <div className="row wrap sync-actions">
                      {(r.kind === 'local-only' || r.kind === 'push') && <button className="btn sm primary" disabled={off} onClick={() => act(r, 'push')}>{I.upload} Upload</button>}
                      {(r.kind === 'pull' || r.kind === 'remote-only') && <button className="btn sm primary" disabled={off} onClick={() => act(r, 'pull')}>{I.download} Download</button>}
                      {r.kind === 'conflict' && <>
                        <button className="btn sm" disabled={off} onClick={() => arm('push:' + r.id, () => act(r, 'push-force'))}>{armed === 'push:' + r.id ? 'Sure? Replace the server copy' : 'Keep this device’s copy'}</button>
                        <button className="btn sm" disabled={off} onClick={() => arm('pull:' + r.id, () => act(r, 'pull'))}>{armed === 'pull:' + r.id ? 'Sure? Replace this device’s copy' : 'Keep the server’s copy'}</button>
                      </>}
                      {r.remote && <button className="btn sm ghost danger" disabled={off} onClick={() => arm('delete:' + r.id, () => act(r, 'delete'))}>{armed === 'delete:' + r.id ? 'Sure? Delete from server' : 'Delete from server'}</button>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="muted small">History is merged between devices. Covers and everything else follow the copy you keep.</p>
        </>
      )}
      {err && <p className="error-box">{err}</p>}
    </Modal>
  );
}
