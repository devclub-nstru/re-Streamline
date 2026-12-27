'use client';

/** Last-resort boundary (errors in the root layout). Must render its own <html>, so styles are inline. */
export default function GlobalError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif",
          display: 'grid',
          placeItems: 'center',
          minHeight: '100vh',
          margin: 0,
          background: '#f3f3f1',
          color: '#1b1b1a'
        }}
      >
        <div
          style={{
            maxWidth: 460,
            margin: 16,
            padding: '36px 32px',
            borderRadius: 22,
            background: '#ffffff',
            border: '1px solid #e9e9e5'
          }}
        >
          <p style={{ margin: 0, fontSize: 14, color: '#73736e' }}>streamline</p>
          <h1
            style={{
              margin: '14px 0 10px',
              fontSize: 34,
              fontWeight: 400,
              lineHeight: 1.1,
              letterSpacing: '-0.02em'
            }}
          >
            Something went wrong.
          </h1>
          <p style={{ margin: '0 0 24px', fontSize: 15, lineHeight: 1.55, color: '#73736e' }}>
            StreamLine hit an unexpected error. Try again, and if it keeps happening, reload the
            page.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              height: 44,
              padding: '0 18px',
              border: 0,
              borderRadius: 10,
              background: '#1b1b1a',
              color: '#ffffff',
              font: 'inherit',
              fontSize: 15,
              fontWeight: 500,
              cursor: 'pointer'
            }}
          >
            Try again
          </button>
          {error.digest && (
            <p style={{ margin: '18px 0 0', fontSize: 12.5, color: '#a3a39d' }}>
              Reference: {error.digest}
            </p>
          )}
        </div>
      </body>
    </html>
  );
}
