'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  Film,
  Lock,
  MailCheck,
  Megaphone,
  Presentation,
  Radio,
  SlidersHorizontal,
  UserPlus,
  Wrench
} from 'lucide-react';
import type { AnnouncementTone, PlatformSettingsDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { ago } from '@/components/admin/shared';
import { AnnouncementBar } from '@/components/shell/PlatformBanner';
import {
  Box,
  Choice,
  Field,
  FieldGrid,
  Group,
  Pill,
  Row,
  SaveBar,
  SettingsTabs,
  Switch,
  errText
} from '@/components/settings/shared';
import {
  SettingsSearch,
  useHashFocus,
  type SearchEntry
} from '@/components/settings/SettingsSearch';

const TABS = [
  { id: 'general', label: 'General', desc: 'Who can join StreamLine.' },
  {
    id: 'features',
    label: 'Features & limits',
    desc: 'Turn platform features on or off and set limits. Staff are never blocked.'
  },
  { id: 'maintenance', label: 'Maintenance', desc: 'Pause changes across the platform.' },
  {
    id: 'announcement',
    label: 'Announcement',
    desc: 'A message at the top of every page.'
  },
  {
    id: 'legal',
    label: 'Legal & contact',
    desc: 'Details shown on the public legal pages.'
  }
] as const;
type TabId = (typeof TABS)[number]['id'];

const tabHref = (id: string, anchor?: string) =>
  `/admin/settings${id === 'general' ? '' : `?tab=${id}`}${anchor ? `#${anchor}` : ''}`;

const INDEX: SearchEntry[] = (
  [
    ['general', 'signups', 'New sign-ups', 'registration register closed beta spam'],
    ['general', 'age', 'Minimum age', 'coppa gdpr 13 16 18 children'],
    ['features', 'live', 'Going live', 'streaming broadcast pause obs go live'],
    ['features', 'live', 'Require a verified email to go live', 'email verify spam'],
    ['features', 'replays', 'Replays', 'recording vod archive storage'],
    ['features', 'meetings', 'Meetings', 'calls video meet pause'],
    ['features', 'meeting-limit', 'Meetings per host', 'limit concurrent'],
    ['maintenance', 'read-only', 'Maintenance mode', 'read-only downtime upgrade pause'],
    ['maintenance', 'maint-message', 'Maintenance message', 'banner text'],
    ['announcement', 'ann-message', 'Announcement message', 'banner news incident'],
    ['announcement', 'ann-tone', 'Announcement tone', 'info warning critical colour'],
    ['announcement', 'ann-schedule', 'Announcement end time and link', 'expires until link url'],
    ['legal', 'operator', 'Operator', 'company owner name'],
    ['legal', 'contacts', 'Support and legal email', 'contact dsa law enforcement'],
    ['legal', 'grievance', 'Grievance Officer', 'india it rules complaints'],
    ['legal', 'pages', 'Public legal pages', 'terms privacy guidelines']
  ] as const
).map(([tab, anchor, title, terms]) => ({
  href: tabHref(tab, anchor),
  title,
  where: TABS.find((t) => t.id === tab)!.label,
  terms
}));

const AGES: [number, string][] = [
  [13, 'The minimum in the US (COPPA) and the lowest the GDPR allows.'],
  [14, 'Required by some EU countries.'],
  [15, 'Required by some EU countries.'],
  [16, 'The GDPR default when a country sets no lower age.'],
  [18, 'Adults only.']
];

const TONES: [AnnouncementTone, string, string][] = [
  ['info', 'Info', 'New features and tips. People can dismiss it.'],
  ['warning', 'Warning', 'Planned maintenance or degraded service. People can dismiss it.'],
  ['critical', 'Critical', 'Outages and urgent policy changes. Stays until it ends.']
];

/** datetime-local value <-> ISO */
const toLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

type Save = (patch: Partial<PlatformSettingsDTO>, msg?: string) => Promise<boolean>;

function General({ s, canEdit, save }: { s: PlatformSettingsDTO; canEdit: boolean; save: Save }) {
  return (
    <>
      <Group
        id="signups"
        title="New sign-ups"
        desc="Pause registrations during spam waves or a closed beta. Invited staff can still sign up."
      >
        <Box flush>
          <Row
            htmlFor="adm-signups"
            icon={<UserPlus size={17} />}
            title={
              <>
                Allow new accounts{' '}
                {s.signupsEnabled ? <Pill tone="ok">Open</Pill> : <Pill tone="warn">Paused</Pill>}
              </>
            }
            desc={
              s.signupsEnabled
                ? 'Anyone can create an account.'
                : 'The sign-up page explains that registrations are paused.'
            }
          >
            <Switch
              id="adm-signups"
              label="Allow new sign-ups"
              checked={s.signupsEnabled}
              disabled={!canEdit}
              onChange={(v) =>
                void save({ signupsEnabled: v }, v ? 'Sign-ups open.' : 'Sign-ups paused.')
              }
            />
          </Row>
        </Box>
      </Group>
      <Group
        id="age"
        title="Minimum age"
        desc="Shown at sign-up and in the Terms. Check the rules in the countries you operate in."
      >
        <Box flush>
          {AGES.map(([age, desc]) => (
            <Choice
              key={age}
              name="minimum-age"
              checked={s.minimumAge === age}
              disabled={!canEdit}
              onChange={() => void save({ minimumAge: age }, `Minimum age set to ${age}.`)}
              title={`${age}+`}
              desc={desc}
            />
          ))}
        </Box>
      </Group>
    </>
  );
}

function Features({ s, canEdit, save }: { s: PlatformSettingsDTO; canEdit: boolean; save: Save }) {
  const confirm = useConfirm();
  const pause = async (
    key: 'streamingEnabled' | 'meetingsEnabled' | 'replaysEnabled',
    on: boolean,
    what: { title: string; description: string; on: string; off: string }
  ) => {
    if (!on) {
      const ok = await confirm({
        title: what.title,
        description: what.description,
        confirmLabel: 'Pause',
        danger: true
      });
      if (!ok) return;
    }
    void save({ [key]: on }, on ? what.on : what.off);
  };
  const state = (on: boolean) => (on ? <Pill tone="ok">On</Pill> : <Pill tone="warn">Paused</Pill>);
  return (
    <>
      <Group
        id="live"
        title="Going live"
        desc="Pausing stops new broadcasts from starting. Streams that are already live keep going until they end."
        danger={!s.streamingEnabled}
      >
        <Box flush tone={s.streamingEnabled ? undefined : 'warn'}>
          <Row
            htmlFor="adm-streaming"
            icon={<Radio size={17} />}
            title={<>Allow going live {state(s.streamingEnabled)}</>}
            desc="From the browser and from OBS with a stream key."
          >
            <Switch
              id="adm-streaming"
              label="Allow going live"
              checked={s.streamingEnabled}
              disabled={!canEdit}
              onChange={(v) =>
                void pause('streamingEnabled', v, {
                  title: 'Pause going live?',
                  description:
                    'Creators who try to start a stream are told it is paused. Live streams continue.',
                  on: 'Going live is on.',
                  off: 'Going live is paused.'
                })
              }
            />
          </Row>
          <Row
            htmlFor="adm-verified-live"
            icon={<MailCheck size={17} />}
            title="Require a verified email to go live"
            desc="Cuts down on throwaway accounts streaming spam. People are told to confirm their email first."
          >
            <Switch
              id="adm-verified-live"
              label="Require a verified email to go live"
              checked={s.requireVerifiedEmailToLive}
              disabled={!canEdit}
              onChange={(v) =>
                void save(
                  { requireVerifiedEmailToLive: v },
                  v ? 'A verified email is now required to go live.' : 'Anyone can go live.'
                )
              }
            />
          </Row>
        </Box>
      </Group>

      <Group
        id="replays"
        title="Replays"
        desc="When paused, new broadcasts are not saved as replays. Existing replays stay available."
        danger={!s.replaysEnabled}
      >
        <Box flush tone={s.replaysEnabled ? undefined : 'warn'}>
          <Row
            htmlFor="adm-replays"
            icon={<Film size={17} />}
            title={<>Save broadcasts as replays {state(s.replaysEnabled)}</>}
            desc="Useful when storage is nearly full. Creators can still turn replays off per stream."
          >
            <Switch
              id="adm-replays"
              label="Save broadcasts as replays"
              checked={s.replaysEnabled}
              disabled={!canEdit}
              onChange={(v) =>
                void pause('replaysEnabled', v, {
                  title: 'Pause replays?',
                  description:
                    'Broadcasts that start from now on are not recorded. This cannot be undone for those broadcasts.',
                  on: 'Replays are on.',
                  off: 'Replays are paused.'
                })
              }
            />
          </Row>
        </Box>
      </Group>

      <Group
        id="meetings"
        title="Meetings"
        desc="Pausing stops new meetings and new people joining. Calls already running are not cut off; end them from Meetings if needed."
        danger={!s.meetingsEnabled}
        aside={
          <Link href="/admin/meetings" className="sl-sg-link-out">
            Open Meetings <ExternalLink size={13} />
          </Link>
        }
      >
        <Box flush tone={s.meetingsEnabled ? undefined : 'warn'}>
          <Row
            htmlFor="adm-meetings"
            icon={<Presentation size={17} />}
            title={<>Allow meetings {state(s.meetingsEnabled)}</>}
            desc="Private video calls at /meet."
          >
            <Switch
              id="adm-meetings"
              label="Allow meetings"
              checked={s.meetingsEnabled}
              disabled={!canEdit}
              onChange={(v) =>
                void pause('meetingsEnabled', v, {
                  title: 'Pause meetings?',
                  description:
                    'Nobody can start a meeting or join one until you turn this back on.',
                  on: 'Meetings are on.',
                  off: 'Meetings are paused.'
                })
              }
            />
          </Row>
        </Box>
      </Group>

      <Group
        id="meeting-limit"
        title="Meetings per host"
        desc="How many meetings one person can run at the same time."
      >
        <Box flush>
          {[1, 2, 3, 5, 10].map((n) => (
            <Choice
              key={n}
              name="meeting-limit"
              checked={s.maxLiveMeetingsPerHost === n}
              disabled={!canEdit}
              onChange={() =>
                void save(
                  { maxLiveMeetingsPerHost: n },
                  `Hosts can run ${n} meeting${n === 1 ? '' : 's'} at once.`
                )
              }
              title={`${n} at a time`}
              desc={n === 3 ? 'Default.' : n === 1 ? 'Strictest.' : undefined}
            />
          ))}
        </Box>
      </Group>
    </>
  );
}

function Maintenance({
  s,
  canEdit,
  save
}: {
  s: PlatformSettingsDTO;
  canEdit: boolean;
  save: Save;
}) {
  const confirm = useConfirm();
  const [msg, setMsg] = useState(s.maintenanceMessage ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => setMsg(s.maintenanceMessage ?? ''), [s.maintenanceMessage]);
  const dirty = (s.maintenanceMessage ?? '') !== msg.trim();

  const toggle = async (on: boolean) => {
    if (on) {
      const ok = await confirm({
        title: 'Turn on maintenance mode?',
        description: 'Creators cannot go live and nobody can sign up until you turn it off.',
        confirmLabel: 'Turn on',
        danger: true
      });
      if (!ok) return;
    }
    void save({ maintenanceMode: on }, on ? 'Maintenance mode is on.' : 'Maintenance mode is off.');
  };

  return (
    <>
      <Group
        id="read-only"
        title="Maintenance mode"
        desc="Pauses sign-ups, going live, uploads and other changes for everyone except staff. Watching and live chat keep working."
        danger={s.maintenanceMode}
      >
        <Box flush tone={s.maintenanceMode ? 'danger' : undefined}>
          <Row
            htmlFor="adm-maint"
            icon={<Wrench size={17} />}
            title={
              <>
                Read-only mode {s.maintenanceMode ? <Pill tone="bad">On</Pill> : <Pill>Off</Pill>}
              </>
            }
            desc={
              s.maintenanceMode
                ? 'Everyone sees the maintenance banner. Turn it off when you are done.'
                : 'Everyone will see a banner while it is on.'
            }
          >
            <Switch
              id="adm-maint"
              label="Maintenance mode"
              checked={s.maintenanceMode}
              disabled={!canEdit}
              onChange={(v) => void toggle(v)}
            />
          </Row>
        </Box>
      </Group>
      <form
        onSubmit={async (e: FormEvent) => {
          e.preventDefault();
          setBusy(true);
          await save({ maintenanceMessage: msg.trim() || null }, 'Message saved.');
          setBusy(false);
        }}
      >
        <Group
          id="maint-message"
          title="Message"
          desc="Shown in the banner and returned when someone tries a paused action."
        >
          <Field label="Maintenance message" hideLabel hint={`${msg.length} / 500`}>
            <textarea
              className="sl-input"
              rows={3}
              value={msg}
              maxLength={500}
              disabled={!canEdit}
              onChange={(e) => setMsg(e.target.value)}
              placeholder="We're upgrading StreamLine. Back in about 30 minutes."
            />
          </Field>
        </Group>
        {canEdit && (
          <SaveBar
            dirty={dirty}
            busy={busy}
            onDiscard={() => setMsg(s.maintenanceMessage ?? '')}
            label="Save message"
          />
        )}
      </form>
    </>
  );
}

function Announcement({
  s,
  canEdit,
  save
}: {
  s: PlatformSettingsDTO;
  canEdit: boolean;
  save: Save;
}) {
  const initial = () => ({
    text: s.announcement ?? '',
    tone: s.announcementTone,
    link: s.announcementLink ?? '',
    until: toLocal(s.announcementUntil)
  });
  const [ann, setAnn] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setAnn(initial()), [s]); // eslint-disable-line
  const saved = initial();
  const dirty =
    JSON.stringify({ ...ann, text: ann.text.trim(), link: ann.link.trim() }) !==
    JSON.stringify(saved);
  const live =
    !!s.announcement && (!s.announcementUntil || new Date(s.announcementUntil) > new Date());
  const pastEnd = !!ann.until && new Date(ann.until) <= new Date();

  const publish = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await save(
      {
        announcement: ann.text.trim(),
        announcementTone: ann.tone,
        announcementLink: ann.link.trim() || null,
        announcementUntil: ann.until ? new Date(ann.until).toISOString() : null
      },
      s.announcement ? 'Banner updated.' : 'Banner published.'
    );
    setBusy(false);
  };

  return (
    <form onSubmit={publish}>
      <Group
        id="ann-message"
        title="Message"
        desc="A short line about new features, incidents or policy changes."
        aside={
          live ? (
            <Pill tone="ok">Live now</Pill>
          ) : s.announcement ? (
            <Pill>Ended</Pill>
          ) : (
            <Pill>Off</Pill>
          )
        }
      >
        <Field label="Banner text" hideLabel hint={`${ann.text.length} / 300`}>
          <input
            className="sl-input"
            value={ann.text}
            maxLength={300}
            disabled={!canEdit}
            onChange={(e) => setAnn({ ...ann, text: e.target.value })}
            placeholder="Scheduled maintenance on Saturday 02:00–03:00 UTC."
          />
        </Field>
        <div className="sl-sg-preview">
          <span className="sl-sf-label">Preview</span>
          {ann.text.trim() ? (
            <AnnouncementBar
              text={ann.text.trim()}
              tone={ann.tone}
              link={ann.link.trim() || null}
            />
          ) : (
            <div className="sl-sg-preview-empty">Type a message to see the banner.</div>
          )}
        </div>
      </Group>

      <Group id="ann-tone" title="Tone" desc="Sets the colour and whether people can dismiss it.">
        <Box flush>
          {TONES.map(([t, label, desc]) => (
            <Choice
              key={t}
              name="announcement-tone"
              checked={ann.tone === t}
              disabled={!canEdit}
              onChange={() => setAnn({ ...ann, tone: t })}
              title={label}
              desc={desc}
            />
          ))}
        </Box>
      </Group>

      <Group
        id="ann-schedule"
        title="Schedule and link"
        desc="Leave the end empty to keep the banner up until you remove it."
      >
        <FieldGrid>
          <Field
            label="Ends (optional)"
            error={pastEnd ? 'This time has passed, so the banner would not show.' : undefined}
          >
            <input
              className="sl-input"
              type="datetime-local"
              value={ann.until}
              disabled={!canEdit}
              onChange={(e) => setAnn({ ...ann, until: e.target.value })}
            />
          </Field>
          <Field label="Link (optional)" hint="A page on StreamLine or a full URL.">
            <input
              className="sl-input"
              value={ann.link}
              maxLength={300}
              disabled={!canEdit}
              onChange={(e) => setAnn({ ...ann, link: e.target.value })}
              placeholder="/docs/guidelines"
            />
          </Field>
        </FieldGrid>
      </Group>

      {canEdit && (
        <div className={`sl-savebar${dirty ? ' dirty' : ''}`}>
          <span className="sl-savebar-note">
            {dirty ? (
              <>
                <i aria-hidden="true" /> Not published yet
              </>
            ) : null}
          </span>
          {s.announcement && (
            <button
              type="button"
              className="sl-btn"
              disabled={busy}
              onClick={() =>
                void save(
                  { announcement: null, announcementLink: null, announcementUntil: null },
                  'Banner removed.'
                )
              }
            >
              Remove banner
            </button>
          )}
          {dirty && (
            <button type="button" className="sl-btn" onClick={() => setAnn(initial())}>
              Discard
            </button>
          )}
          <button
            type="submit"
            className="sl-btn sl-btn-primary"
            disabled={busy || !ann.text.trim() || pastEnd || (!dirty && live)}
          >
            {busy ? 'Publishing…' : s.announcement ? 'Update banner' : 'Publish banner'}
          </button>
        </div>
      )}
    </form>
  );
}

type LegalKey =
  'operatorName' | 'contactEmail' | 'legalEmail' | 'grievanceOfficer' | 'grievanceEmail';
const LEGAL_KEYS: LegalKey[] = [
  'operatorName',
  'contactEmail',
  'legalEmail',
  'grievanceOfficer',
  'grievanceEmail'
];

function Legal({ s, canEdit, save }: { s: PlatformSettingsDTO; canEdit: boolean; save: Save }) {
  const initial = () =>
    Object.fromEntries(LEGAL_KEYS.map((k) => [k, s[k] ?? ''])) as Record<LegalKey, string>;
  const [legal, setLegal] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setLegal(initial()), [s]); // eslint-disable-line
  const dirty = LEGAL_KEYS.some((k) => legal[k].trim() !== (s[k] ?? ''));
  const input = (k: LegalKey, ph: string, type = 'text') => (
    <input
      className="sl-input"
      type={type}
      value={legal[k]}
      disabled={!canEdit}
      onChange={(e) => setLegal({ ...legal, [k]: e.target.value })}
      placeholder={ph}
    />
  );

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await save(
          Object.fromEntries(LEGAL_KEYS.map((k) => [k, legal[k].trim() || null])),
          'Legal details saved.'
        );
        setBusy(false);
      }}
    >
      <Group
        id="operator"
        title="Operator"
        desc="The company or person running StreamLine, as named in the Terms and Privacy policy."
      >
        <Field label="Operator name" hideLabel>
          {input('operatorName', 'StreamLine Technologies Pvt. Ltd.')}
        </Field>
      </Group>
      <Group
        id="contacts"
        title="Contact emails"
        desc="The EU Digital Services Act asks for a single point of contact for users and authorities."
      >
        <FieldGrid>
          <Field label="Support email">
            {input('contactEmail', 'support@example.com', 'email')}
          </Field>
          <Field label="Legal and law-enforcement email">
            {input('legalEmail', 'legal@example.com', 'email')}
          </Field>
        </FieldGrid>
      </Group>
      <Group
        id="grievance"
        title="Grievance Officer"
        desc="India's IT Rules ask for a named officer who handles complaints."
      >
        <FieldGrid>
          <Field label="Name">{input('grievanceOfficer', 'Full name')}</Field>
          <Field label="Email">{input('grievanceEmail', 'grievance@example.com', 'email')}</Field>
        </FieldGrid>
      </Group>
      <Group
        id="pages"
        title="Public pages"
        desc="These details fill the pages below. Have a lawyer review them before launch."
      >
        <Box flush>
          {(
            [
              ['/docs/terms', 'Terms of service'],
              ['/docs/guidelines', 'Community guidelines'],
              ['/docs/privacy', 'Privacy policy'],
              ['/docs/legal', 'Legal and contact']
            ] as const
          ).map(([href, label]) => (
            <Link key={href} href={href} target="_blank" className="sl-sg-row sl-sg-row-link">
              <span className="sl-sg-row-text">
                <b>{label}</b>
                <small>{href}</small>
              </span>
              <ExternalLink size={15} className="sl-sg-row-go" />
            </Link>
          ))}
        </Box>
      </Group>
      {canEdit && (
        <SaveBar
          dirty={dirty}
          busy={busy}
          onDiscard={() => setLegal(initial())}
          label="Save legal details"
        />
      )}
    </form>
  );
}

function Settings() {
  const qc = useQueryClient();
  const params = useSearchParams();
  const { user } = useSession();
  const canEdit = user?.role === 'SUPER_ADMIN';
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'general') as TabId;
  const section = TABS.find((t) => t.id === tab)!;
  const { data: s } = useQuery({ queryKey: ['admin', 'settings'], queryFn: api.admin.settings });
  useHashFocus(tab, !!s);

  const save: Save = async (patch, msg = 'Saved.') => {
    try {
      const next = await api.admin.updateSettings(patch);
      qc.setQueryData(['admin', 'settings'], next);
      void qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      void qc.invalidateQueries({ queryKey: ['platform'] });
      toast.success(msg);
      return true;
    } catch (e) {
      toast.error(errText(e));
      return false;
    }
  };

  if (!s) return <Skeleton height={500} radius={22} />;
  const annLive =
    !!s.announcement && (!s.announcementUntil || new Date(s.announcementUntil) > new Date());
  const paused = [s.streamingEnabled, s.replaysEnabled, s.meetingsEnabled].filter((x) => !x).length;

  return (
    <div className="sl-settings2">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <div className="sl-ph-crumb">
            <Link href="/admin">Admin console</Link> <span aria-hidden="true">/</span>{' '}
            <span className="sl-ph-crumb-here">Settings</span>
          </div>
          <h1 className="sl-ph-title">Platform settings</h1>
          <p>
            Switches that affect everyone on StreamLine.
            {s.updatedAt
              ? ` Last changed ${ago(s.updatedAt)}${s.updatedBy ? ` by ${s.updatedBy}` : ''}.`
              : ''}
          </p>
        </div>
        <div className="sl-ph-actions">
          <SettingsSearch entries={INDEX} />
        </div>
      </header>

      <div className="sl-sec sl-adm-glance">
        <div className="sl-sec-body sl-adm2-cols-4">
          <Link
            href={tabHref('general', 'signups')}
            scroll={false}
            className="sl-sec-card sl-glance"
          >
            <span className="sl-glance-k">
              <UserPlus size={15} /> Sign-ups
            </span>
            <b>{s.signupsEnabled ? 'Open' : 'Paused'}</b>
            <small>Minimum age {s.minimumAge}+</small>
          </Link>
          <Link
            href={tabHref('features', 'live')}
            scroll={false}
            className={`sl-sec-card sl-glance${paused ? ' warn' : ''}`}
          >
            <span className="sl-glance-k">
              <SlidersHorizontal size={15} /> Features
            </span>
            <b>{paused ? `${paused} paused` : 'All on'}</b>
            <small>Live, replays, meetings</small>
          </Link>
          <Link
            href={tabHref('maintenance', 'read-only')}
            scroll={false}
            className={`sl-sec-card sl-glance${s.maintenanceMode ? ' bad' : ''}`}
          >
            <span className="sl-glance-k">
              <Wrench size={15} /> Maintenance
            </span>
            <b>{s.maintenanceMode ? 'On' : 'Off'}</b>
            <small>{s.maintenanceMode ? 'Changes are paused' : 'Everything is running'}</small>
          </Link>
          <Link
            href={tabHref('announcement', 'ann-message')}
            scroll={false}
            className="sl-sec-card sl-glance"
          >
            <span className="sl-glance-k">
              <Megaphone size={15} /> Announcement
            </span>
            <b>{annLive ? 'Live' : 'Off'}</b>
            <small>
              {annLive
                ? s.announcementUntil
                  ? `Until ${new Date(s.announcementUntil).toLocaleString(undefined, {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}`
                  : 'Until you remove it'
                : 'No banner showing'}
            </small>
          </Link>
        </div>
      </div>

      {!canEdit && (
        <div className="sl-sg-notice">
          <Lock size={16} /> Only super admins can change these settings. You can view them.
        </div>
      )}

      <SettingsTabs
        label="Platform settings sections"
        active={tab}
        items={TABS.map((t) => ({ id: t.id, label: t.label, href: tabHref(t.id) }))}
      />

      <div className="sl-sg-lead">
        <h2>{section.label}</h2>
        <p>{section.desc}</p>
      </div>

      <div className="sl-sg-list">
        {tab === 'general' && <General s={s} canEdit={canEdit} save={save} />}
        {tab === 'features' && <Features s={s} canEdit={canEdit} save={save} />}
        {tab === 'maintenance' && <Maintenance s={s} canEdit={canEdit} save={save} />}
        {tab === 'announcement' && <Announcement s={s} canEdit={canEdit} save={save} />}
        {tab === 'legal' && <Legal s={s} canEdit={canEdit} save={save} />}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <Suspense fallback={<Skeleton height={500} radius={22} />}>
        <Settings />
      </Suspense>
    </StaffOnly>
  );
}
