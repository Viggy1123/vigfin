import { useAuth } from '../../lib/auth';
import { THEMES, setTheme, useTheme } from '../../lib/theme';
import { setTrailers, useTrailersOn } from '../../lib/trailers';
import { useAutoFocus } from '../focus';
import { changeServer } from '../platform';

export default function Settings() {
  const theme = useTheme();
  const trailers = useTrailersOn();
  const { session, signOut } = useAuth();
  useAutoFocus();
  return (
    <div className="page">
      <h1>Settings</h1>
      <h2 className="set__h">Look</h2>
      <div data-row className="set">
        {THEMES.map((t) => (
          <button key={t.id} className={`theme ${theme === t.id ? 'theme--on' : ''}`} data-current={theme === t.id ? '' : undefined} data-autofocus={theme === t.id ? '' : undefined} onClick={() => setTheme(t.id)}>
            <i style={{ background: t.swatch }} />
            {t.label.replace(' (default)', '')}
          </button>
        ))}
      </div>
      <h2 className="set__h">Home</h2>
      <div data-row className="set">
        <button className={`btn ${trailers ? 'btn--on' : ''}`} role="switch" aria-checked={trailers} onClick={() => setTrailers(!trailers)}>
          Play trailers: {trailers ? 'On' : 'Off'}
        </button>
      </div>
      <h2 className="set__h">Account</h2>
      <p className="set__p">
        Signed in as {session?.userName} on {location.host}
      </p>
      <div data-row className="set">
        <button className="btn" onClick={() => signOut()}>
          Sign out
        </button>
        {changeServer && (
          <button className="btn" onClick={changeServer}>
            Change server
          </button>
        )}
      </div>
    </div>
  );
}
