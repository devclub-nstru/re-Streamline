import Link from 'next/link';
import { Compass, Home } from 'lucide-react';
import '@/styles/app.css';
import '@/styles/design-system.css';
import { PlatformRoot } from '@/components/shell/PlatformRoot';
import { ViewerShell } from '@/components/shell/ViewerShell';

export const metadata = { title: 'Page not found · StreamLine' };

export default function NotFound() {
  return (
    <PlatformRoot>
      <ViewerShell>
        <div className="sl-404">
          <div className="sl-404-screen" aria-hidden="true">
            <span className="sl-404-tally">Off air</span>
            <b>404</b>
          </div>
          <div className="sl-404-text">
            <h1>This page isn&apos;t broadcasting.</h1>
            <p>
              The link may be old, or the channel, stream or replay was moved or removed. Try the
              search at the top, or head somewhere that&apos;s live.
            </p>
            <div className="sl-404-actions">
              <Link href="/" className="sl-btn sl-btn-primary">
                <Home size={16} /> Go home
              </Link>
              <Link href="/browse" className="sl-btn">
                <Compass size={16} /> Explore
              </Link>
            </div>
          </div>
        </div>
      </ViewerShell>
    </PlatformRoot>
  );
}
