'use client';

import { notFound, useParams } from 'next/navigation';
import { useRequireSession } from '@/lib/session';
import { PageSkeleton } from '@/components/app/primitives';
import { ProfileSection } from '@/components/settings/ProfileSection';
import { AccountSection } from '@/components/settings/AccountSection';
import { SecuritySection } from '@/components/settings/SecuritySection';
import { NotificationsSection } from '@/components/settings/NotificationsSection';
import { PlaybackSection } from '@/components/settings/PlaybackSection';
import { PrivacySection } from '@/components/settings/PrivacySection';
import { ChannelSection } from '@/components/settings/ChannelSection';
import {
  SettingsSearch,
  useHashFocus,
  type SearchEntry
} from '@/components/settings/SettingsSearch';
import { SettingsTabs } from '@/components/settings/shared';

const SECTIONS = [
  {
    id: 'profile',
    label: 'Profile',
    desc: 'How you appear on your channel, in chat and in search.'
  },
  { id: 'account', label: 'Account', desc: 'Your username, email address and account details.' },
  {
    id: 'security',
    label: 'Security',
    desc: 'Your password and the devices signed in to your account.'
  },
  {
    id: 'notifications',
    label: 'Notifications',
    desc: 'What StreamLine tells you about, and how.'
  },
  { id: 'playback', label: 'Playback', desc: 'Theme, video quality and how replays play.' },
  { id: 'privacy', label: 'Privacy & data', desc: 'Watch history, blocked users and your data.' },
  { id: 'channel', label: 'Channel', desc: 'Your channel link, banner and stream key.' }
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

const href = (id: string, anchor?: string) =>
  `${id === 'profile' ? '/settings' : `/settings/${id}`}${anchor ? `#${anchor}` : ''}`;

/** Every setting people might look for, with words they might type. */
const INDEX: SearchEntry[] = (
  [
    ['profile', 'photo', 'Profile photo', 'avatar picture image upload'],
    ['profile', 'display-name', 'Display name', 'name nickname'],
    ['profile', 'bio', 'Bio', 'about description'],
    ['profile', 'links', 'Links', 'website socials youtube twitter discord'],
    ['account', 'username', 'Username', 'handle rename channel url'],
    ['account', 'email', 'Email address', 'mail verify change'],
    ['account', 'about', 'Member since and account ID', 'joined id support'],
    ['account', 'delete', 'Delete account', 'remove close deactivate'],
    ['security', 'password', 'Password', 'change reset login'],
    ['security', 'devices', 'Where you’re signed in', 'sessions devices sign out logout'],
    ['notifications', 'channels', 'How we reach you', 'email in-app followers replay news'],
    ['notifications', 'channel-bells', 'Channel notifications', 'bell live alerts following'],
    ['playback', 'theme', 'Theme', 'dark light mode appearance'],
    ['playback', 'quality', 'Default quality', 'video resolution 1080p 720p data'],
    ['playback', 'autoplay', 'Autoplay next replay', 'autoplay countdown'],
    ['playback', 'shortcuts', 'Keyboard shortcuts', 'keys hotkeys'],
    ['privacy', 'visibility', 'Show liked replays', 'likes public channel'],
    ['privacy', 'history', 'Watch history', 'pause clear recently watched resume'],
    ['privacy', 'blocked', 'Blocked users', 'block unblock'],
    ['privacy', 'data', 'Download your data', 'export gdpr privacy policy'],
    ['channel', 'channel-link', 'Channel link', 'share url'],
    ['channel', 'banner', 'Banner', 'header cover image'],
    ['channel', 'stream-key', 'Stream key', 'obs rtmp encoder'],
    ['channel', 'studio', 'Creator Studio', 'dashboard analytics moderation recordings']
  ] as const
).map(([tab, anchor, title, terms]) => ({
  href: href(tab, anchor),
  title,
  where: SECTIONS.find((s) => s.id === tab)!.label,
  terms
}));

export default function SettingsPage() {
  const params = useParams<{ section?: string[] }>();
  const { user } = useRequireSession();
  const id = (params.section?.[0] ?? 'profile') as SectionId;
  const section = SECTIONS.find((s) => s.id === id);
  useHashFocus(id, !!user);
  if (!section || (params.section?.length ?? 0) > 1) notFound();
  if (!user) return <PageSkeleton cards={0} />;

  return (
    <div className="sl-settings2">
      <header className="sl-ph">
        <div className="sl-ph-text">
          <div className="sl-ph-crumb">Your account</div>
          <h1 className="sl-ph-title">Settings</h1>
          <p>Manage your account, security, notifications and how StreamLine works for you.</p>
        </div>
        <div className="sl-ph-actions">
          <SettingsSearch entries={INDEX} />
        </div>
      </header>

      <SettingsTabs
        label="Settings sections"
        active={id}
        items={SECTIONS.map((s) => ({ id: s.id, label: s.label, href: href(s.id) }))}
      />

      <div className="sl-sg-lead">
        <h2>{section.label}</h2>
        <p>{section.desc}</p>
      </div>

      <div className="sl-sg-list">
        {id === 'profile' && <ProfileSection />}
        {id === 'account' && <AccountSection />}
        {id === 'security' && <SecuritySection />}
        {id === 'notifications' && <NotificationsSection />}
        {id === 'playback' && <PlaybackSection />}
        {id === 'privacy' && <PrivacySection />}
        {id === 'channel' && <ChannelSection />}
      </div>
    </div>
  );
}
