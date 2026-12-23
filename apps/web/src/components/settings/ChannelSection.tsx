'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChartNoAxesColumn,
  ChevronRight,
  Clapperboard,
  Copy,
  ExternalLink,
  ImageUp,
  Images,
  KeyRound,
  LayoutDashboard,
  ShieldCheck,
  Video
} from 'lucide-react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { PresetPicker } from '@/components/app/PresetPicker';
import { BANNER_PRESETS } from '@/lib/presets';
import { Box, Group, Pill, Row, errText, fmtDate } from './shared';

const STUDIO: [string, string, string, ReactNode][] = [
  ['/studio', 'Dashboard', 'Your channel at a glance', <LayoutDashboard key="d" size={17} />],
  ['/studio/streams', 'Streams', 'Create, schedule and manage', <Video key="s" size={17} />],
  [
    '/studio/recordings',
    'Recordings',
    'Publish or hide replays',
    <Clapperboard key="r" size={17} />
  ],
  [
    '/studio/analytics',
    'Analytics',
    'Viewers and watch time',
    <ChartNoAxesColumn key="a" size={17} />
  ],
  ['/studio/moderation', 'Moderation', 'Chat rules, team, bans', <ShieldCheck key="m" size={17} />]
];

const copy = (text: string, msg: string) => {
  void navigator.clipboard?.writeText(text);
  toast.success(msg);
};

export function ChannelSection() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user, setUser } = useSession();
  const [uploading, setUploading] = useState(false);
  const [gallery, setGallery] = useState(false);
  const { data: key, isLoading } = useQuery({
    queryKey: ['stream-key'],
    queryFn: api.streamKey.get
  });
  const [revealed, setRevealed] = useState<string | null>(null);
  if (!user) return null;
  const channelUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/channel/${user.username}` : '';

  const rotate = async () => {
    if (key?.exists) {
      const ok = await confirm({
        title: 'Generate a new stream key?',
        description:
          'The old key stops working immediately. Update OBS or your encoder with the new key.',
        confirmLabel: 'Generate new key',
        danger: true
      });
      if (!ok) return;
    }
    try {
      const issued = await api.streamKey.rotate();
      setRevealed(issued.key);
      qc.setQueryData(['stream-key'], issued);
      toast.success('New key generated. Copy it now; it won’t be shown again.');
    } catch (err) {
      toast.error(errText(err));
    }
  };

  const onBanner = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    try {
      setUser(await api.account.uploadBanner(f));
      toast.success('Banner updated.');
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      <Group
        id="channel-link"
        title="Channel link"
        desc="Share it so people can find and follow you."
      >
        <div className="sl-sg-inline">
          <code className="sl-sg-code">{channelUrl.replace(/^https?:\/\//, '')}</code>
          <button
            type="button"
            className="sl-btn"
            onClick={() => copy(channelUrl, 'Channel link copied.')}
          >
            <Copy size={15} /> Copy
          </button>
          <Link href={`/channel/${user.username}`} className="sl-btn">
            <ExternalLink size={15} /> Open
          </Link>
        </div>
      </Group>

      <Group
        id="banner"
        title="Banner"
        desc="Shown across the top of your channel. Pick one of ours or upload a wide image: 2560 × 420 works best, PNG, JPEG or WebP up to 6 MB."
      >
        <div className="sl-sg-banner">
          {user.bannerUrl ? (
            <img src={user.bannerUrl} alt="Current banner" />
          ) : (
            <span>No banner yet</span>
          )}
        </div>
        <div className="sl-sg-btns">
          <label className={`sl-btn sl-btn-sm${uploading ? ' is-disabled' : ''}`}>
            <ImageUp size={15} /> {uploading ? 'Uploading…' : user.bannerUrl ? 'Replace' : 'Upload'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              disabled={uploading}
              onChange={(e) => {
                void onBanner(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            className="sl-btn sl-btn-sm"
            onClick={() => setGallery(true)}
            disabled={uploading}
          >
            <Images size={15} /> Choose a banner
          </button>
          {user.bannerUrl && (
            <button
              type="button"
              className="sl-btn sl-btn-sm sl-btn-quiet"
              onClick={async () => {
                try {
                  setUser(await api.account.removeBanner());
                  toast.success('Banner removed.');
                } catch (err) {
                  toast.error(errText(err));
                }
              }}
            >
              Remove
            </button>
          )}
        </div>
        <PresetPicker
          open={gallery}
          onOpenChange={setGallery}
          title="Choose a banner"
          description="Shown across the top of your channel page."
          presets={BANNER_PRESETS}
          shape="banner"
          onPick={(f) => onBanner(f)}
        />
      </Group>

      <Group
        id="stream-key"
        title="Stream key"
        desc="Used by OBS and other streaming software. Going live from your browser doesn't need it. Treat it like a password."
        aside={
          <Link href="/docs/going-live#software" target="_blank" className="sl-sg-link-out">
            How to set up OBS <ExternalLink size={13} />
          </Link>
        }
      >
        {isLoading ? (
          <Skeleton height={64} radius={14} />
        ) : (
          <Box flush tone={revealed ? 'warn' : undefined}>
            {revealed ? (
              <div className="sl-sg-reveal">
                <b>Copy your new key now. It won&apos;t be shown again.</b>
                <div className="sl-sg-inline">
                  <code className="sl-sg-code">{revealed}</code>
                  <button
                    type="button"
                    className="sl-btn sl-btn-primary"
                    onClick={() => copy(revealed, 'Stream key copied.')}
                  >
                    <Copy size={15} /> Copy key
                  </button>
                </div>
              </div>
            ) : (
              <Row
                icon={<KeyRound size={17} />}
                title={
                  key?.exists ? (
                    <>
                      Key starting <code>{key.prefix}…</code> <Pill tone="ok">Active</Pill>
                    </>
                  ) : (
                    'No stream key yet'
                  )
                }
                desc={
                  key?.exists
                    ? key.rotatedAt
                      ? `Created ${fmtDate(key.rotatedAt)}`
                      : 'Created when you set up your channel'
                    : 'Generate one to stream from OBS or another encoder.'
                }
              >
                <button type="button" className="sl-btn sl-btn-sm" onClick={() => void rotate()}>
                  {key?.exists ? 'Generate new key' : 'Generate key'}
                </button>
              </Row>
            )}
          </Box>
        )}
      </Group>

      <Group
        id="studio"
        title="Creator Studio"
        desc="Everything else about your channel lives in Studio."
      >
        <Box flush>
          {STUDIO.map(([href, title, sub, icon]) => (
            <Link key={href} href={href} className="sl-sg-row sl-sg-row-link">
              <span className="sl-sg-row-ic">{icon}</span>
              <span className="sl-sg-row-text">
                <b>{title}</b>
                <small>{sub}</small>
              </span>
              <ChevronRight size={16} className="sl-sg-row-go" />
            </Link>
          ))}
        </Box>
      </Group>
    </>
  );
}
