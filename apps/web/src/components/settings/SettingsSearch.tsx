'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CornerDownLeft, Search } from 'lucide-react';

export interface SearchEntry {
  href: string;
  title: string;
  /** The tab it lives on. */
  where: string;
  /** Extra words people might type. */
  terms: string;
}

const FOCUS_EVENT = 'sl-settings-focus';

/** Scroll a settings group into view and highlight it briefly. Waits for it to render. */
function focusGroup(anchor: string) {
  let tries = 0;
  const go = () => {
    const el = document.getElementById(anchor);
    if (!el) {
      if (tries++ < 30) window.setTimeout(go, 80);
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.remove('flash');
    void el.offsetWidth; // restart the animation
    el.classList.add('flash');
    window.setTimeout(() => el.classList.remove('flash'), 1800);
  };
  go();
}

/** Follow #anchors on load, on tab change and when the search picks a result. */
export function useHashFocus(tab: string, ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const hash = window.location.hash.slice(1);
    if (hash) focusGroup(decodeURIComponent(hash));
  }, [tab, ready]);
  useEffect(() => {
    const on = (e: Event) => focusGroup((e as CustomEvent<string>).detail);
    window.addEventListener(FOCUS_EVENT, on);
    return () => window.removeEventListener(FOCUS_EVENT, on);
  }, []);
}

/** Find a setting by name and jump to it, on any tab. */
export function SettingsSearch({
  entries,
  placeholder = 'Search settings'
}: {
  entries: SearchEntry[];
  placeholder?: string;
}) {
  const router = useRouter();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const results = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return entries
      .map((e) => {
        const title = e.title.toLowerCase();
        const hay = `${title} ${e.where.toLowerCase()} ${e.terms}`;
        if (!words.every((w) => hay.includes(w))) return null;
        const score = (title.startsWith(words[0]) ? 0 : 2) + (title.includes(words[0]) ? 0 : 1);
        return { e, score };
      })
      .filter((x): x is { e: SearchEntry; score: number } => !!x)
      .sort((a, b) => a.score - b.score)
      .slice(0, 7)
      .map((x) => x.e);
  }, [q, entries]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => {
      document.removeEventListener('mousedown', close);
    };
  }, []);

  const pick = (e: SearchEntry) => {
    setOpen(false);
    setQ('');
    input.current?.blur();
    router.push(e.href, { scroll: false });
    const anchor = e.href.split('#')[1];
    if (anchor) window.dispatchEvent(new CustomEvent(FOCUS_EVENT, { detail: anchor }));
  };

  const show = open && q.trim().length > 0;

  return (
    <div className="sl-setsearch" ref={box}>
      <label className="sl-setsearch-field">
        <Search size={16} />
        <input
          ref={input}
          value={q}
          placeholder={placeholder}
          role="combobox"
          aria-expanded={show}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={show && results[active] ? `${listId}-${active}` : undefined}
          aria-label={placeholder}
          onChange={(e) => (setQ(e.target.value), setOpen(true))}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(results.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter' && results[active]) {
              e.preventDefault();
              pick(results[active]);
            } else if (e.key === 'Escape') {
              setOpen(false);
              input.current?.blur();
            }
          }}
        />
      </label>
      {show && (
        <ul className="sl-setsearch-list" id={listId} role="listbox">
          {results.length === 0 ? (
            <li className="sl-setsearch-empty">No settings match “{q.trim()}”.</li>
          ) : (
            results.map((r, i) => (
              <li
                key={r.href}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'on' : ''}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => (e.preventDefault(), pick(r))}
              >
                <span>
                  <b>{r.title}</b>
                  <small>{r.where}</small>
                </span>
                {i === active && <CornerDownLeft size={14} />}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
