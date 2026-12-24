import type { ReactNode } from 'react';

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
