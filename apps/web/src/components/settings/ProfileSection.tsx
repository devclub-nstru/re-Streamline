'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Camera, ExternalLink, Link2, Plus, Smile, Trash2 } from 'lucide-react';
import type { ProfileLink } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/app/ui';
import { toast } from '@/components/app/primitives';
import { VerifyBanner } from '@/components/app/VerifyBanner';
import { PresetPicker } from '@/components/app/PresetPicker';
import { AVATAR_PRESETS } from '@/lib/presets';
import { Field, Group, SaveBar, errText } from './shared';

const MAX_LINKS = 5;
const URL_RE = /^https?:\/\/\S+$/i;

function PhotoGroup() {
  const { user, setUser } = useSession();
  const [gallery, setGallery] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  if (!user) return null;

  const onAvatar = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) return void toast.error('Images must be 2 MB or smaller.');
    setBusy(true);
    try {
      setUser(await api.account.uploadAvatar(f));
      toast.success('Photo updated.');
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  return (
    <Group
      id="photo"
      title="Profile photo"
      desc="Shown next to your name in chat, on your channel and in search. Changes save straight away."
    >
      <div className="sl-sg-photo">
        <Avatar name={user.username} size={72} src={user.avatarUrl} />
        <div className="sl-sg-photo-text">
          <b>{user.displayName || user.username}</b>
          <small>PNG, JPEG or WebP, up to 2 MB. Square images look best.</small>
          <div className="sl-sg-btns">
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(e) => void onAvatar(e.target.files?.[0])}
            />
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => file.current?.click()}
              disabled={busy}
            >
              <Camera size={15} /> {busy ? 'Uploading…' : 'Upload photo'}
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => setGallery(true)}
              disabled={busy}
            >
              <Smile size={15} /> Choose an avatar
            </button>
            {user.avatarUrl && (
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-quiet"
                disabled={busy}
                onClick={async () => {
                  try {
                    setUser(await api.account.removeAvatar());
                    toast.success('Photo removed.');
                  } catch (err) {
                    toast.error(errText(err));
                  }
                }}
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
      <PresetPicker
        open={gallery}
        onOpenChange={setGallery}
        title="Choose an avatar"
        description="Pick a profile picture. You can switch or upload your own any time."
        presets={AVATAR_PRESETS}
        shape="avatar"
        onPick={(f) => onAvatar(f)}
      />
    </Group>
  );
}

function DetailsForm() {
  const { user, setUser } = useSession();
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [links, setLinks] = useState<ProfileLink[]>([]);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setDisplayName(user?.displayName ?? '');
    setBio(user?.bio ?? '');
    setLinks(user?.links ?? []);
  };
  useEffect(reset, [user?.id]); // eslint-disable-line

  if (!user) return null;
  const dirty =
    displayName.trim() !== (user.displayName ?? '') ||
    bio.trim() !== (user.bio ?? '') ||
    JSON.stringify(links) !== JSON.stringify(user.links ?? []);
  const badUrl = (u: string) => !!u.trim() && !URL_RE.test(u.trim());
  const linkError = links.some((l) => badUrl(l.url))
    ? 'Addresses start with https:// or http://.'
    : links.some((l) => l.url.trim() && !l.label.trim())
      ? 'Give each link a label.'
      : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setUser(
        await api.account.updateProfile({
          displayName: displayName.trim() || null,
          bio: bio.trim() || null,
          links: links
            .filter((l) => l.label.trim() || l.url.trim())
            .map((l) => ({ label: l.label.trim(), url: l.url.trim() }))
        })
      );
      toast.success('Profile saved.');
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const setLink = (i: number, patch: Partial<ProfileLink>) =>
    setLinks(links.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <form onSubmit={save}>
      <Group
        id="display-name"
        title="Display name"
        desc="Shown instead of your username in most places. Your username stays in your channel link."
      >
        <Field label="Display name" hideLabel hint={`${displayName.length} / 50`}>
          <input
            className="sl-input"
            value={displayName}
            maxLength={50}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={user.username}
          />
        </Field>
      </Group>

      <Group
        id="bio"
        title="Bio"
        desc="A few lines on your channel page about you and what you stream."
      >
        <Field label="Bio" hideLabel hint={`${bio.length} / 300`}>
          <textarea
            className="sl-input"
            rows={4}
            maxLength={300}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Tell viewers what your channel is about."
          />
        </Field>
      </Group>

      <Group
        id="links"
        title="Links"
        desc={`Up to ${MAX_LINKS} links on your channel page: your website, socials or a Discord server.`}
      >
        <div className="sl-sg-links">
          {links.length > 0 && (
            <div className="sl-sg-link sl-sg-link-head" aria-hidden="true">
              <span />
              <span>Label</span>
              <span>Address</span>
              <span />
            </div>
          )}
          {links.map((l, i) => (
            <div key={i} className="sl-sg-link">
              <Link2 size={16} />
              <input
                className="sl-input"
                value={l.label}
                maxLength={30}
                placeholder="YouTube"
                aria-label={`Link ${i + 1} label`}
                onChange={(e) => setLink(i, { label: e.target.value })}
              />
              <input
                className="sl-input"
                value={l.url}
                maxLength={300}
                placeholder="https://"
                aria-label={`Link ${i + 1} address`}
                aria-invalid={badUrl(l.url)}
                onChange={(e) => setLink(i, { url: e.target.value })}
              />
              <button
                type="button"
                className="sl-icon-btn"
                aria-label={`Remove link ${i + 1}`}
                onClick={() => setLinks(links.filter((_, j) => j !== i))}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          {linkError && <small className="sl-sf-error">{linkError}</small>}
          {links.length < MAX_LINKS && (
            <button
              type="button"
              className="sl-btn sl-btn-sm sl-sg-add"
              onClick={() => setLinks([...links, { label: '', url: '' }])}
            >
              <Plus size={15} /> Add {links.length ? 'another link' : 'a link'}
            </button>
          )}
        </div>
      </Group>

      <SaveBar
        dirty={dirty}
        busy={busy}
        disabled={!!linkError}
        onDiscard={reset}
        label="Save profile"
        note={
          <Link href={`/channel/${user.username}`} className="sl-savebar-link">
            See how your channel looks <ExternalLink size={13} />
          </Link>
        }
      />
    </form>
  );
}

export function ProfileSection() {
  const { user } = useSession();
  if (!user) return null;
  return (
    <>
      {!user.emailVerified && <VerifyBanner email={user.email} />}
      <PhotoGroup />
      <DetailsForm />
    </>
  );
}
