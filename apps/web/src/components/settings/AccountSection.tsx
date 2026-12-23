'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AtSign, CalendarDays, Copy, Download, Fingerprint, Mail } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { toast } from '@/components/app/primitives';
import { VerifyBanner } from '@/components/app/VerifyBanner';
import { Box, Field, Group, Pill, Row, errText, fmtDate } from './shared';

const COOLDOWN_DAYS = 30;

function UsernameGroup() {
  const { user, setUser } = useSession();
  const [value, setValue] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const changedAt = user.usernameChangedAt ? new Date(user.usernameChangedAt) : null;
  const nextAllowed = changedAt ? new Date(changedAt.getTime() + COOLDOWN_DAYS * 86400_000) : null;
  const locked = !!nextAllowed && nextAllowed > new Date();
  const valid = /^[a-zA-Z0-9_]{3,30}$/.test(value);
  const origin = typeof window !== 'undefined' ? window.location.host : 'streamline';

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setUser(await api.account.changeUsername(value));
      toast.success('Username changed.');
      setEditing(false);
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Group
      id="username"
      title="Username"
      desc={`Your public handle and channel link. You can change it once every ${COOLDOWN_DAYS} days.`}
    >
      {!editing ? (
        <Box flush>
          <Row
            icon={<AtSign size={17} />}
            title={`@${user.username}`}
            desc={
              locked
                ? `You can change it again on ${nextAllowed!.toLocaleDateString()}.`
                : `${origin}/channel/${user.username}`
            }
          >
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              disabled={locked}
              onClick={() => (setValue(user.username), setEditing(true))}
            >
              Change
            </button>
          </Row>
        </Box>
      ) : (
        <form onSubmit={save} className="sl-sg-stack">
          <Field
            label="New username"
            hint="3 to 30 letters, numbers or underscores."
            error={value && !valid ? 'Use 3 to 30 letters, numbers or underscores.' : undefined}
          >
            <span className="sl-sf-affix">
              <span>@</span>
              <input
                className="sl-input"
                value={value}
                maxLength={30}
                autoFocus
                onChange={(e) => setValue(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
              />
            </span>
          </Field>
          <p className="sl-sg-note">
            Your channel link changes to <code>/channel/{value || '…'}</code>. If you stream with
            OBS, the server path changes to <code>live/{value || '…'}</code>.
          </p>
          <div className="sl-sg-btns end">
            <button type="button" className="sl-btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="sl-btn sl-btn-primary"
              disabled={!valid || value === user.username || busy}
            >
              {busy ? 'Saving…' : 'Save username'}
            </button>
          </div>
        </form>
      )}
    </Group>
  );
}

function EmailGroup() {
  const { user } = useSession();
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setSent(await api.account.requestEmailChange(email.trim(), password));
      setEditing(false);
      setPassword('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not start the change.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Group
      id="email"
      title="Email address"
      desc="Used to sign in and for account and security emails. It is never shown publicly."
    >
      {!editing ? (
        <Box flush>
          <Row
            icon={<Mail size={17} />}
            title={
              <>
                {user.email}{' '}
                {user.emailVerified ? (
                  <Pill tone="ok">Verified</Pill>
                ) : (
                  <Pill tone="warn">Not verified</Pill>
                )}
              </>
            }
            desc={
              sent
                ? `${sent} Open the link to finish; your email stays the same until then.`
                : 'Primary address'
            }
          >
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => (setEditing(true), setSent(null))}
            >
              Change
            </button>
          </Row>
        </Box>
      ) : (
        <form onSubmit={save} className="sl-sg-stack">
          <div className="sl-sf-grid">
            <Field label="New email">
              <input
                className="sl-input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            </Field>
            <Field label="Current password">
              <input
                className="sl-input"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </div>
          <p className="sl-sg-note">
            We&apos;ll send a confirmation link to the new address and let your current address
            know.
          </p>
          <div className="sl-sg-btns end">
            <button type="button" className="sl-btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="sl-btn sl-btn-primary"
              disabled={busy || !email || !password}
            >
              {busy ? 'Sending…' : 'Send confirmation'}
            </button>
          </div>
        </form>
      )}
    </Group>
  );
}

function DeleteGroup() {
  const { user, setUser } = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  return (
    <Group
      id="delete"
      danger
      title="Delete account"
      desc="Permanently deletes your account, channel, streams, replays, chat messages, follows and watch history. This can't be undone."
    >
      {!open ? (
        <Box flush tone="danger">
          <Row
            icon={<Download size={17} />}
            title="Want a copy first?"
            desc="Download everything StreamLine stores about you before you go."
          >
            <a className="sl-btn sl-btn-sm" href={api.account.exportUrl()} download>
              Download data
            </a>
          </Row>
          <Row title="Delete my account" desc="You'll be asked to confirm with your password.">
            <button
              type="button"
              className="sl-btn sl-btn-sm sl-btn-danger"
              onClick={() => setOpen(true)}
            >
              Delete account…
            </button>
          </Row>
        </Box>
      ) : (
        <form
          className="sl-sg-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await api.account.deleteAccount(password);
              setUser(null);
              router.replace('/');
            } catch (err) {
              toast.error(errText(err));
              setBusy(false);
            }
          }}
        >
          <div className="sl-sf-grid">
            <Field
              label={
                <>
                  Type <code>{user.username}</code> to confirm
                </>
              }
            >
              <input
                className="sl-input"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
              />
            </Field>
            <Field label="Password">
              <input
                className="sl-input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </div>
          <div className="sl-sg-btns end">
            <button
              type="button"
              className="sl-btn"
              onClick={() => (setOpen(false), setPassword(''), setTyped(''))}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="sl-btn sl-btn-danger-solid"
              disabled={busy || typed !== user.username || !password}
            >
              {busy ? 'Deleting…' : 'Delete forever'}
            </button>
          </div>
        </form>
      )}
    </Group>
  );
}

export function AccountSection() {
  const { user } = useSession();
  if (!user) return null;
  return (
    <>
      {!user.emailVerified && <VerifyBanner email={user.email} />}
      <UsernameGroup />
      <EmailGroup />
      <Group id="about" title="About your account" desc="Details support may ask you for.">
        <Box flush>
          <Row
            icon={<CalendarDays size={17} />}
            title="Member since"
            desc={fmtDate(user.createdAt, 'long')}
          />
          <Row icon={<Fingerprint size={17} />} title="Account ID" desc={<code>{user.id}</code>}>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => {
                void navigator.clipboard?.writeText(user.id);
                toast.success('Account ID copied.');
              }}
            >
              <Copy size={14} /> Copy
            </button>
          </Row>
        </Box>
      </Group>
      <DeleteGroup />
    </>
  );
}
