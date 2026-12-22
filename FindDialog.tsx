import { useState } from 'react';
import type { Book } from './db';
import { findMisspellings, findText, MAX_GROUPS, replaceHits, SCOPES, type Done, type Hit, type Miss, type Scope } from './search';
import { Field, Modal } from './ui';

const STEP = 100;
const n = (x: number, one: string, many = one + 's') => `${x.toLocaleString()} ${x === 1 ? one : many}`;

export function FindDialog({ book, initial, runExclusive, onClose }: { book: Book; initial: string; runExclusive: (fn: () => Promise<void>) => Promise<void>; onClose: () => void }) {
  const [mode, setMode] = useState<'replace' | 'spell'>('replace');
  const [query, setQuery] = useState(initial);
  const [to, setTo] = useState('');
  const [word, setWord] = useState('');
  const [max, setMax] = useState(2);
  const [swapped, setSwapped] = useState(true);
  const [whole, setWhole] = useState(true);
  const [matchCase, setMatchCase] = useState(false);
  const [keepCase, setKeepCase] = useState(true);
  const [prefix, setPrefix] = useState(true);
  const [scopes, setScopes] = useState<Set<Scope>>(new Set(SCOPES.map((s) => s.id)));
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());          // unticked matches
  const [groups, setGroups] = useState<{ groups: Miss[]; cut: number } | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());            // ticked spellings
  const [openG, setOpenG] = useState<string | null>(null);
  const [limit, setLimit] = useState(STEP);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState(false);
  const [done, setDone] = useState<(Done & { what: string; undone?: boolean }) | null>(null);

  const reset = () => { setHits(null); setGroups(null); setErr(''); setAsk(false); setDone(null); };
  /** Any change of the search makes the shown results outdated. */
  const ch = <T,>(set: (v: T) => void) => (v: T) => { set(v); reset(); };
  const toggle = (s: Set<string>, id: string) => { const x = new Set(s); x.has(id) ? x.delete(id) : x.add(id); return x; };

  const find = async () => {
    reset();
    if (mode === 'replace' && !query.trim()) return setErr('Write the word to find.');
    if (mode === 'spell' && !/^[\p{L}\p{M}\p{N}'’\-]+$/u.test(word.trim())) return setErr('Write one correctly spelled word, without spaces.');
    if (!scopes.size) return setErr('Choose at least one place to search.');
    setBusy(true); setLimit(STEP); setOff(new Set()); setOn(new Set()); setOpenG(null);
    try {
      if (mode === 'replace') setHits(await findText(book.id, query, to, { whole, matchCase, keepCase, arabicPrefix: book.language === 'ar' && prefix, scopes }));
      else setGroups(await findMisspellings(book.id, word, max, { swapped, keepCase, scopes }));
    } catch (e) { setErr(String((e as Error).message ?? e)); } finally { setBusy(false); }
  };

  const chosen: Hit[] = mode === 'replace' ? (hits ?? []).filter((h) => !off.has(h.id)) : (groups?.groups ?? []).filter((g) => on.has(g.word)).flatMap((g) => g.hits);
  const what = mode === 'replace' ? `“${query.trim()}” → ${to ? `“${to}”` : 'nothing (deleted)'}` : `${n(on.size, 'spelling')} → “${word.trim()}”`;

  const apply = async () => {
    setBusy(true); setErr('');
    try {
      let r: Done | null = null;
      await runExclusive(async () => { r = await replaceHits(book.id, chosen, what); });
      setHits(null); setGroups(null); setAsk(false);
      if (r) setDone({ ...(r as Done), what });
    } catch (e) { setErr(String((e as Error).message ?? e)); } finally { setBusy(false); }
  };
  const undo = async () => {
    if (!done) return;
    setBusy(true);
    try { await runExclusive(done.undo); setDone({ ...done, undone: true }); } catch (e) { setErr(String((e as Error).message ?? e)); } finally { setBusy(false); }
  };

  const line = (h: Hit) => (
    <span className="hit-text" dir="auto"><span className="muted">{h.before}</span><del>{h.text}</del>{h.to && <ins>{h.to}</ins>}<span className="muted">{h.after}</span></span>
  );
  const perScope = SCOPES.map((s) => ({ ...s, count: chosen.filter((h) => h.scope === s.id).length })).filter((s) => s.count);
  const short = mode === 'spell' && word.trim() && max >= Math.ceil([...word.trim()].length / 2);

  return (
    <Modal title="Find & replace" onClose={onClose} wide
      footer={ask ? <>
        <span className="grow confirm-q"><b>Replace {n(chosen.length, 'match', 'matches')}?</b> <span dir="auto">{what}</span><br />
          <span className="muted small">{perScope.map((s) => `${s.label} ${s.count.toLocaleString()}`).join(' · ')}</span></span>
        <button className="btn ghost" disabled={busy} onClick={() => setAsk(false)}>Back</button>
        <button className="btn danger-solid" disabled={busy} onClick={apply}>{busy ? 'Replacing…' : 'Yes, replace'}</button>
      </> : <>
        <button className="btn ghost" onClick={onClose}>Close</button><span className="grow" />
        {(hits?.length || groups?.groups.length) ? <button className="btn primary" disabled={busy || !chosen.length} onClick={() => setAsk(true)}>Replace {chosen.length.toLocaleString()}…</button> : null}
      </>}>
      <div className="seg">
        <button className={mode === 'replace' ? 'on' : ''} onClick={() => { setMode('replace'); reset(); }}>Replace a word</button>
        <button className={mode === 'spell' ? 'on' : ''} onClick={() => { setMode('spell'); reset(); if (!word && /^\S+$/.test(query.trim())) setWord(query.trim()); }}>Misspelling finder</button>
      </div>
      <form className="find-form" onSubmit={(e) => { e.preventDefault(); find(); }}>
        {mode === 'replace' ? (
          <div className="grid2">
            <Field label="Find"><input dir="auto" autoFocus value={query} onChange={(e) => ch(setQuery)(e.target.value)} /></Field>
            <Field label="Replace with"><input dir="auto" value={to} placeholder="(leave empty to delete)" onChange={(e) => ch(setTo)(e.target.value)} /></Field>
          </div>
        ) : (
          <div className="grid2">
            <Field label="Correct word"><input dir="auto" autoFocus value={word} onChange={(e) => ch(setWord)(e.target.value)} /></Field>
            <div className="field"><span className="field-label">Different characters, up to</span>
              <div className="stepper"><button type="button" className="btn" disabled={max <= 0} onClick={() => ch(setMax)(max - 1)} aria-label="Fewer">−</button><b>{max}</b>
                <button type="button" className="btn" disabled={max >= 6} onClick={() => ch(setMax)(max + 1)} aria-label="More">+</button></div>
            </div>
          </div>
        )}
        <div className="row wrap checks-row">
          {mode === 'replace' ? <>
            <label className="check"><input type="checkbox" checked={whole} onChange={(e) => ch(setWhole)(e.target.checked)} /> Whole word</label>
            {book.language === 'ar' && whole && <label className="check"><input type="checkbox" checked={prefix} onChange={(e) => ch(setPrefix)(e.target.checked)} /> Also after و ف ب ل ك</label>}
            <label className="check"><input type="checkbox" checked={matchCase} onChange={(e) => ch(setMatchCase)(e.target.checked)} /> Match case</label>
          </> : <label className="check"><input type="checkbox" checked={swapped} onChange={(e) => ch(setSwapped)(e.target.checked)} /> Swapped characters</label>}
          <label className="check"><input type="checkbox" checked={keepCase} onChange={(e) => ch(setKeepCase)(e.target.checked)} /> Keep capital letters</label>
        </div>
        <div className="row wrap checks-row">
          <span className="field-label">Search in</span>
          {SCOPES.map((s) => <label key={s.id} className="check"><input type="checkbox" checked={scopes.has(s.id)} onChange={() => { setScopes(toggle(scopes, s.id) as Set<Scope>); reset(); }} /> {s.label}</label>)}
        </div>
        {short && <p className="warn-box">{max} different characters is a lot for a word this short. Expect many unrelated words.</p>}
        <div className="row"><button type="submit" className="btn primary" disabled={busy}>{busy && !ask ? 'Searching…' : 'Find'}</button>
          {mode === 'spell' && <span className="muted small">A changed, missing or extra letter counts as 1.</span>}</div>
      </form>

      {err && <p className="error-box">{err}</p>}
      {done && (
        <div className="done-box">
          {done.undone ? <span>Undone. Everything is back to how it was.</span>
            : <><span className="grow">Replaced {n(done.count, 'match', 'matches')}: <span dir="auto">{done.what}</span>{done.skipped > 0 && `. ${n(done.skipped, 'match', 'matches')} had changed meanwhile and stayed as they were`}</span>
              {done.count > 0 && <button className="btn sm" disabled={busy} onClick={undo}>Undo</button>}</>}
        </div>
      )}

      {hits && (hits.length === 0 ? <p className="muted">No matches.</p> : (
        <div className="hits">
          <div className="row"><b className="grow">{n(hits.length, 'match', 'matches')}</b>
            <button className="btn ghost sm" onClick={() => setOff(off.size ? new Set() : new Set(hits.map((h) => h.id)))}>{off.size ? 'Select all' : 'Select none'}</button></div>
          <ul className="hit-list">
            {hits.slice(0, limit).map((h) => (
              <li key={h.id}><label className={'hit' + (off.has(h.id) ? ' off' : '')}>
                <input type="checkbox" checked={!off.has(h.id)} onChange={() => { setOff(toggle(off, h.id)); setAsk(false); }} />
                <span className="hit-main">{line(h)}<span className="muted small" dir="auto">{h.where}</span></span>
              </label></li>
            ))}
          </ul>
          {hits.length > limit && <button className="btn ghost sm" onClick={() => setLimit(limit + STEP)}>Show {Math.min(STEP, hits.length - limit)} more. The {(hits.length - limit).toLocaleString()} not shown are selected too unless you select none.</button>}
        </div>
      ))}

      {groups && (groups.groups.length === 0 ? <p className="muted">No similar words found.</p> : (
        <div className="hits">
          <div className="row"><b className="grow">{n(groups.groups.length, 'spelling')} found</b>
            <button className="btn ghost sm" onClick={() => setOn(on.size ? new Set() : new Set(groups.groups.map((g) => g.word)))}>{on.size ? 'Select none' : 'Select all'}</button></div>
          <ul className="hit-list">
            {groups.groups.slice(0, limit).map((g) => (
              <li key={g.word}>
                <div className="hit">
                  <label className="hit-pick"><input type="checkbox" checked={on.has(g.word)} onChange={() => { setOn(toggle(on, g.word)); setAsk(false); }} />
                    <b dir="auto">{g.word}</b><span className={'badge-k ' + (g.kind === 'swapped' ? 'new' : 'upd')}>{g.kind === 'swapped' ? 'swapped' : n(g.kind, 'character')}</span>
                    <span className="muted small">×{g.hits.length.toLocaleString()}</span></label>
                  <button className="btn ghost sm" onClick={() => setOpenG(openG === g.word ? null : g.word)}>{openG === g.word ? 'Hide' : 'Where?'}</button>
                </div>
                {openG === g.word && <ul className="hit-where">{g.hits.slice(0, 20).map((h) => <li key={h.id}>{line(h)}<span className="muted small" dir="auto">{h.where}</span></li>)}{g.hits.length > 20 && <li className="muted small">…and {g.hits.length - 20} more</li>}</ul>}
              </li>
            ))}
          </ul>
          {groups.groups.length > limit && <button className="btn ghost sm" onClick={() => setLimit(limit + STEP)}>Show more ({groups.groups.length - limit} left)</button>}
          {groups.cut > 0 && <p className="muted small">Only the {MAX_GROUPS} closest spellings are listed. Lower the number of characters for a shorter list.</p>}
        </div>
      ))}
    </Modal>
  );
}
