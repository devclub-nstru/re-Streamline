'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import type { VideoQualityPreference } from '@streamline/types';
import { Skeleton } from '@/components/app/primitives';
import { Box, Choice, Group, Row, Switch } from './shared';
import { usePreferences } from './NotificationsSection';

/** Keys the player and pages read locally (kept in sync with the account preferences). */
export const LOCAL_QUALITY = 'sl-quality';
export const LOCAL_AUTOPLAY = 'sl-autoplay-next';

const QUALITIES: [VideoQualityPreference, string, string][] = [
  ['auto', 'Auto', 'Recommended. Picks the best quality your connection can handle.'],
  ['1080p', '1080p', 'Full HD when the stream offers it.'],
  ['720p', '720p', 'HD. A good balance of picture and data.'],
  ['480p', '480p', 'Saves data on mobile connections.'],
  ['360p', '360p', 'Lowest data use.']
];

const THEMES = [
  ['light', 'Light'],
  ['dark', 'Dark'],
  ['system', 'System']
] as const;

const SHORTCUTS: [string, string][] = [
  ['Space / K', 'Play or pause'],
  ['← / →', 'Back or forward 5 seconds'],
  ['J / L', 'Back or forward 10 seconds'],
  ['0 – 9', 'Jump to 0%–90% of a replay'],
  ['↑ / ↓', 'Volume'],
  ['M', 'Mute'],
  ['F', 'Fullscreen'],
  ['I', 'Picture-in-picture'],
  ['C', 'Captions (when available)']
];

export function PlaybackSection() {
  const { theme, setTheme } = useTheme();
  const { prefs, update } = usePreferences();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!prefs) return;
    localStorage.setItem(LOCAL_QUALITY, prefs.playback.quality);
    localStorage.setItem(LOCAL_AUTOPLAY, prefs.playback.autoplayNext ? '1' : '0');
  }, [prefs]);

  return (
    <>
      <Group
        id="theme"
        title="Theme"
        desc="System follows your device's light or dark setting. Saved on this device."
      >
        <div className="sl-theme-opts" role="radiogroup" aria-label="Theme">
          {THEMES.map(([v, label]) => {
            const on = mounted && theme === v;
            return (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={on}
                className={`sl-theme-opt${on ? ' on' : ''}`}
                onClick={() => setTheme(v)}
              >
                <span className="sl-theme-art">
                  <span className={`sl-theme-win ${v}`}>
                    <i />
                    <i />
                  </span>
                </span>
                <span className="sl-theme-lbl">
                  {label}
                  <span className="sl-sg-radio-dot" aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </div>
      </Group>

      <Group
        id="quality"
        title="Default quality"
        desc="Applies when a video starts. You can still change it in the player. Saved to your account, so it works on every device."
      >
        {!prefs ? (
          <Skeleton height={240} radius={14} />
        ) : (
          <Box flush>
            {QUALITIES.map(([v, label, desc]) => (
              <Choice
                key={v}
                name="quality"
                checked={prefs.playback.quality === v}
                onChange={() =>
                  void update({ playback: { quality: v } }, `Default quality set to ${label}.`)
                }
                title={label}
                desc={desc}
              />
            ))}
          </Box>
        )}
      </Group>

      <Group id="autoplay" title="Autoplay" desc="What happens when a replay finishes.">
        {!prefs ? (
          <Skeleton height={64} radius={14} />
        ) : (
          <Box flush>
            <Row
              htmlFor="set-autoplay"
              title="Autoplay next replay"
              desc="Play the next replay after a short countdown."
            >
              <Switch
                id="set-autoplay"
                label="Autoplay next replay"
                checked={prefs.playback.autoplayNext}
                onChange={(v) => void update({ playback: { autoplayNext: v } })}
              />
            </Row>
          </Box>
        )}
      </Group>

      <Group
        id="shortcuts"
        title="Keyboard shortcuts"
        desc="Work in the player. Click the video first so it has focus."
      >
        <Box flush>
          <dl className="sl-sg-keys">
            {SHORTCUTS.map(([k, d]) => (
              <div key={k}>
                <dd>{d}</dd>
                <dt>
                  {k.split(' / ').map((part, i) => (
                    <span key={part}>
                      {i > 0 && <span className="sl-muted"> or </span>}
                      <kbd>{part}</kbd>
                    </span>
                  ))}
                </dt>
              </div>
            ))}
          </dl>
        </Box>
      </Group>
    </>
  );
}
