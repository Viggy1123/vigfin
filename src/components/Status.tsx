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
