import { useLayoutEffect, useRef, useState } from 'react';
import type { Character } from './db';

export function relationsOf(c: Character, all: Character[]) {
  const byId = new Map(all.map((x) => [x.id, x]));
  type R = { other: Character; type: string; dir: 'in' | 'out' };
  const res: R[] = c.relations.filter((r) => byId.has(r.targetId)).map((r) => ({ other: byId.get(r.targetId)!, type: r.type, dir: 'out' }));
  for (const o of all) {
    if (o.id === c.id) continue;
    for (const r of o.relations) if (r.targetId === c.id) res.push({ other: o, type: r.type, dir: 'in' });
  }
  return res;
}

export function Avatar({ c, size = 36 }: { c: Pick<Character, 'name' | 'color'>; size?: number }) {
  const letter = [...(c.name.trim() || '?')][0];
  return <span className="avatar" style={{ width: size, height: size, background: c.color, fontSize: size * 0.45 }}>{letter}</span>;
}

export function CharacterCardBody({ c, all, dir, onSelect }: { c: Character; all: Character[]; dir: 'rtl' | 'ltr'; onSelect?: (id: string) => void }) {
  const rels = relationsOf(c, all);
  return (
    <div className="ccard-body">
      <div className="ccard-top">
        <Avatar c={c} size={44} />
        <div>
          <div className="ccard-name" dir={dir}>{c.name || 'Unnamed'}</div>
          {c.role && <div className="ccard-role" dir="auto">{c.role}</div>}
        </div>
      </div>
      {c.aliases.length > 0 && <div className="ccard-row"><span className="muted">Also:</span> <span dir={dir}>{c.aliases.join(' · ')}</span></div>}
      {c.traits.length > 0 && <div className="tags static">{c.traits.map((t) => <span key={t} className="tag" dir="auto">{t}</span>)}</div>}
      {c.visual && <div className="ccard-sec"><h5>Appearance</h5><p dir="auto">{c.visual}</p></div>}
      {c.bio && <div className="ccard-sec"><h5>Bio</h5><p dir="auto">{c.bio}</p></div>}
      <div className="ccard-sec">
        <h5>Social network</h5>
        {rels.length === 0 ? <p className="muted">No connections yet.</p> : (
          <ul className="rel-list">
            {rels.map((r, i) => (
              <li key={i}>
                <button className="rel-btn" onClick={() => onSelect?.(r.other.id)}>
                  <Avatar c={r.other} size={22} />
                  <span dir={dir}>{r.other.name}</span>
                </button>
                <span className="rel-type" dir="auto">{r.dir === 'out' ? r.type : `${r.type} (of ${c.name})`}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Popover shown when a linked name is clicked in the story. */
export function CharacterPopover({ c, all, rect, dir, onClose, onUnlink, onOpen, onSelect }: {
  c: Character; all: Character[]; rect: DOMRect; dir: 'rtl' | 'ltr';
  onClose: () => void; onUnlink?: () => void; onOpen: () => void; onSelect: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: rect.left, top: rect.bottom + 8 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = Math.min(Math.max(8, rect.left + rect.width / 2 - w / 2), vw - w - 8);
    let top = rect.bottom + 8;
    if (top + h > vh - 8) top = Math.max(8, rect.top - h - 8);
    setPos({ left, top });
  }, [rect, c.id]);
  return (
    <>
      <div className="pop-back" onMouseDown={onClose} />
      <div ref={ref} className="popover ccard" style={{ left: pos.left, top: pos.top }}>
        <CharacterCardBody c={c} all={all} dir={dir} onSelect={onSelect} />
        <div className="ccard-actions">
          {onUnlink && <button className="btn ghost" onClick={onUnlink}>Unlink this word</button>}
          <button className="btn" onClick={onOpen}>Open character</button>
        </div>
      </div>
    </>
  );
}
