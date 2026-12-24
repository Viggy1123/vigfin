import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** A page with nothing on it yet: what belongs here and how to add it. */
export function Empty({ icon, title, text }: { icon?: ReactNode; title: string; text?: string }) {
  return (
    <div className="nothing">
      {icon && <span className="nothing__icon">{icon}</span>}
      <b>{title}</b>
      {text && <p>{text}</p>}
    </div>
  );
}
export function Spinner({ full }: { full?: boolean }) {
  return (
    <div className={full ? 'center-screen' : 'center-pad'}>
      <div className="spinner" />
    </div>
  );
}
export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const status = (error as { status?: number })?.status;
  if (status === 404)
    return (
      <div className="nothing" role="alert">
        <b>This isn't here any more</b>
        <p>It may have been removed from the server.</p>
        <Link className="btn" to="/">
          Go to Home
        </Link>
      </div>
    );
  // fetch throws a TypeError when nothing answered; 502 to 504 is the proxy saying the server behind it didn't
  if (error instanceof TypeError || (status && status >= 502 && status <= 504))
    return (
      <div className="nothing" role="alert">
        <b>Can't reach the server</b>
        <p>Check your connection. If it's fine, the server may be restarting.</p>
        {retry && (
          <button className="btn" onClick={retry}>
            Try again
          </button>
        )}
      </div>
    );
  return (
    <div className="center-pad error">
      <p>Something went wrong: {error instanceof Error ? error.message : String(error)}</p>
      {retry && (
        <button className="btn" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  );
}
