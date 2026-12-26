'use client';

import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  Gavel,
  Radio,
  Scale,
  ShieldCheck,
  Shield,
  FileText,
  Lock,
  MessageSquareWarning,
  Rocket
} from 'lucide-react';
import { DOCS, DOC_GROUPS, type DocEntry } from '@/components/docs/registry';
import { LEGAL_FALLBACK } from '@/components/docs/legal';

const GROUP_TEXT: Record<DocEntry['group'], string> = {
  'Get started': 'Watch, chat and go live.',
  Safety: 'Rules, moderation tools, reporting and appeals.',
  Legal: 'Terms, privacy and how to reach us.'
};

const DOC_ICON: Record<string, React.ReactNode> = {
  'getting-started': <Rocket size={18} />,
  'going-live': <Radio size={18} />,
  'moderating-chat': <ShieldCheck size={18} />,
  'reports-and-appeals': <Gavel size={18} />,
  guidelines: <MessageSquareWarning size={18} />,
  terms: <FileText size={18} />,
  privacy: <Lock size={18} />,
  legal: <Scale size={18} />
};

const strip = (t: string) => t.replace(/^\d+[a-z]?\.\s*/, '');

export default function DocsHome() {
  const start = DOCS.find((d) => d.slug === 'getting-started') ?? DOCS[0];
  const live = DOCS.find((d) => d.slug === 'going-live') ?? DOCS[1];

  return (
    <div className="sl-dh">
      <header className="sl-dh-hero">
        <span className="sl-dh-kicker">
          <BookOpen size={15} /> StreamLine Docs
        </span>
        <h1>Everything you need to watch, stream and stay safe.</h1>
        <p>
          Guides for viewers and creators, the rules everyone follows, and the legal documents that
          apply to you. Press <kbd>⌘K</kbd> to search any page or section.
        </p>
      </header>

      <section className="sl-dh-paths" aria-label="Start here">
        {[start, live].map((d, i) => (
          <Link
            key={d.slug}
            href={`/docs/${d.slug}`}
            className={`sl-dh-path${i === 1 ? ' live' : ''}`}
          >
            <span className="sl-dh-path-k">{i === 0 ? 'New here' : 'Creators'}</span>
            <b>{d.title}</b>
            <span>{d.summary}</span>
            <ol>
              {d
                .sections(LEGAL_FALLBACK)
                .slice(0, 4)
                .map((s) => (
                  <li key={s.id}>{strip(s.title)}</li>
                ))}
            </ol>
            <span className="sl-dh-path-go">
              Read the guide <ArrowRight size={15} />
            </span>
          </Link>
        ))}
      </section>

      {DOC_GROUPS.map((g) => (
        <section key={g} className="sl-sec sl-dh-group">
          <h2 className="sl-sec-head">
            {g === 'Legal' ? (
              <Scale size={16} />
            ) : g === 'Safety' ? (
              <Shield size={16} />
            ) : (
              <Rocket size={16} />
            )}
            {g}
            <span className="sl-sec-count">{GROUP_TEXT[g]}</span>
          </h2>
          <div className="sl-sec-body sl-dh-cards">
            {DOCS.filter((d) => d.group === g).map((d) => {
              const sections = d.sections(LEGAL_FALLBACK);
              return (
                <div key={d.slug} className="sl-sec-card sl-dh-card">
                  <Link href={`/docs/${d.slug}`} className="sl-dh-card-main">
                    <span className="sl-dh-card-ic">
                      {DOC_ICON[d.slug] ?? <FileText size={18} />}
                    </span>
                    <b>{d.title}</b>
                    <span>{d.summary}</span>
                  </Link>
                  <ul className="sl-dh-topics" aria-label={`Sections of ${d.title}`}>
                    {sections.slice(0, 3).map((s) => (
                      <li key={s.id}>
                        <Link href={`/docs/${d.slug}#${s.id}`}>{strip(s.title)}</Link>
                      </li>
                    ))}
                    {sections.length > 3 && (
                      <li className="more">
                        <Link href={`/docs/${d.slug}`}>+{sections.length - 3} more</Link>
                      </li>
                    )}
                  </ul>
                  <small className="sl-dh-updated">Updated {d.updated}</small>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <footer className="sl-dh-help">
        <div>
          <b>Still stuck?</b>
          <span>
            Report a problem from the ⋯ menu on any stream, message or channel, or reach the team on
            the Legal &amp; contact page.
          </span>
        </div>
        <Link href="/docs/legal" className="sl-btn">
          Contact StreamLine
        </Link>
      </footer>
    </div>
  );
}
