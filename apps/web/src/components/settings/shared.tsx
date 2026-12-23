'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ApiError } from '@/lib/api';

/**
 * Settings building blocks, shared by account settings (/settings) and platform settings
 * (/admin/settings).
 *
 * Layout: underline tabs, then groups. A group has its title and description on the left and
 * its controls on the right. Plain fields sit directly in the group; lists, switch rows and
 * tables go in a Box (a grey section holding a white card).
 */

export const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

export interface TabItem {
  id: string;
  label: string;
  href: string;
  count?: number;
}

/** Underline tabs that link to each settings area. */
export function SettingsTabs({
  items,
  active,
  label
}: {
  items: TabItem[];
  active: string;
  label: string;
}) {
  return (
    <nav className="sl-utabs" aria-label={label}>
      {items.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          scroll={false}
          className={t.id === active ? 'on' : ''}
          aria-current={t.id === active ? 'page' : undefined}
        >
          {t.label}
          {!!t.count && <span className="sl-utabs-n">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** One settings group: title and description on the left, controls on the right. */
export function Group({
  id,
  title,
  desc,
  aside,
  danger,
  children
}: {
  id?: string;
  title: ReactNode;
  desc?: ReactNode;
  /** Extra content under the description (a link, a status). */
  aside?: ReactNode;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`sl-sg${danger ? ' danger' : ''}`}>
      <div className="sl-sg-text">
        <h2>{title}</h2>
        {desc && <p>{desc}</p>}
        {aside && <div className="sl-sg-aside">{aside}</div>}
      </div>
      <div className="sl-sg-body">{children}</div>
    </section>
  );
}

/** A grey section holding a white card, with an optional footer row under the card. */
export function Box({
  children,
  foot,
  flush,
  tone
}: {
  children: ReactNode;
  foot?: ReactNode;
  /** No padding inside the card (rows and tables bring their own). */
  flush?: boolean;
  tone?: 'danger' | 'warn';
}) {
  return (
    <div className={`sl-sg-box${tone ? ` ${tone}` : ''}`}>
      <div className={`sl-sg-card${flush ? ' flush' : ''}`}>{children}</div>
      {foot && <div className="sl-sg-foot">{foot}</div>}
    </div>
  );
}

/** A row inside a Box: label and description on the left, a control on the right. */
export function Row({
  title,
  desc,
  icon,
  htmlFor,
  children
}: {
  title: ReactNode;
  desc?: ReactNode;
  icon?: ReactNode;
  /** Makes the whole text clickable for the control with this id. */
  htmlFor?: string;
  children?: ReactNode;
}) {
  const text = (
    <>
      <b>{title}</b>
      {desc && <small>{desc}</small>}
    </>
  );
  return (
    <div className="sl-sg-row">
      {icon && <span className="sl-sg-row-ic">{icon}</span>}
      {htmlFor ? (
        <label htmlFor={htmlFor} className="sl-sg-row-text">
          {text}
        </label>
      ) : (
        <div className="sl-sg-row-text">{text}</div>
      )}
      {children && <div className="sl-sg-row-ctl">{children}</div>}
    </div>
  );
}

/** Label above a control, with an optional hint or error below. */
export function Field({
  label,
  hint,
  error,
  wide,
  hideLabel,
  children
}: {
  label: ReactNode;
  /** The group title already names the field; keep the label for screen readers only. */
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  /** Spans both columns of a FieldGrid. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={`sl-sf${wide ? ' wide' : ''}`}>
      <span className={hideLabel ? 'sl-sr-only' : 'sl-sf-label'}>{label}</span>
      {children}
      {error ? (
        <small className="sl-sf-error">{error}</small>
      ) : (
        hint && <small className="sl-sf-hint">{hint}</small>
      )}
    </label>
  );
}

export function FieldGrid({ children }: { children: ReactNode }) {
  return <div className="sl-sf-grid">{children}</div>;
}

/** A radio choice with a title and a description (used in a list, like the reference). */
export function Choice({
  name,
  checked,
  onChange,
  title,
  desc,
  disabled
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: ReactNode;
  desc?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={`sl-sg-radio${checked ? ' on' : ''}${disabled ? ' disabled' : ''}`}>
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} />
      <span className="sl-sg-radio-dot" aria-hidden="true" />
      <span className="sl-sg-radio-text">
        <b>{title}</b>
        {desc && <small>{desc}</small>}
      </span>
    </label>
  );
}

/** Actions under a form: an unsaved note, Discard and Save. Sticks to the bottom while dirty. */
export function SaveBar({
  dirty,
  busy,
  onDiscard,
  label = 'Save changes',
  disabled,
  note
}: {
  dirty: boolean;
  busy?: boolean;
  onDiscard?: () => void;
  label?: string;
  disabled?: boolean;
  note?: ReactNode;
}) {
  return (
    <div className={`sl-savebar${dirty ? ' dirty' : ''}`}>
      <span className="sl-savebar-note">
        {dirty ? (
          <>
            <i aria-hidden="true" /> You have unsaved changes
          </>
        ) : (
          note
        )}
      </span>
      {dirty && onDiscard && (
        <button type="button" className="sl-btn" onClick={onDiscard} disabled={busy}>
          Discard
        </button>
      )}
      <button type="submit" className="sl-btn sl-btn-primary" disabled={!dirty || busy || disabled}>
        {busy ? 'Saving…' : label}
      </button>
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  id
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <input
      id={id}
      type="checkbox"
      role="switch"
      className="sl-switch"
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/** Small status pill: ok (green), warn (amber), bad (red) or neutral. */
export function Pill({
  tone,
  children
}: {
  tone?: 'ok' | 'warn' | 'bad' | 'live';
  children: ReactNode;
}) {
  return <span className={`sl-sg-pill${tone ? ` ${tone}` : ''}`}>{children}</span>;
}

export function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 90) return 'Active now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export const fmtDate = (iso: string, month: 'short' | 'long' = 'short') =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month, year: 'numeric' });
