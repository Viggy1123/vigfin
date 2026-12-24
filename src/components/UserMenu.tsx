import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { useAuth } from '../lib/auth';
import { classicUrl } from '../lib/classic';
import { useTheme } from '../lib/theme';
import { canHover, setTrailers, useTrailersOn } from '../lib/trailers';
import { IBookmark, IDownload, IEpisodes, IHeart, IParty } from './Icons';

const I = ({ d }: { d: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d={d} />
  </svg>
);
const ICONS = {
  discover: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm-5-3 6.5-3.5L17 7l-6 3L7 17Z',
  profile: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Zm0 14a8 8 0 0 1-6.2-2.9c.9-1.8 3.4-3.1 6.2-3.1s5.3 1.3 6.2 3.1A8 8 0 0 1 12 20Z',
  settings: 'M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1L11 21h4l.4-2.9c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5L19.4 13ZM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z',
  tune: 'M3 17v2h6v-2H3ZM3 5v2h10V5H3Zm10 16v-2h8v-2h-8v-2h-2v6h2ZM7 9v2H3v2h4v2h2V9H7Zm14 4v-2H11v2h10Zm-6-4h2V7h4V5h-4V3h-2v6Z',
  dash: 'M3 13h8V3H3v10Zm0 8h8v-6H3v6Zm10 0h8V11h-8v10Zm0-18v6h8V3h-8Z',
  meta: 'M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25ZM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83Z',
  qc: 'M17 1H7a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3a2 2 0 0 0-2-2Zm0 18H7V5h10v14Zm-5-11-3 3h2v4h2v-4h2l-3-3Z',
  out: 'M10 17v-3H3v-4h7V7l5 5-5 5Zm9-14H11v2h8v14h-8v2h8a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Z',
  trailer: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm6 4v8l6-4-6-4Z',
  classic: 'M4 6h16v2H4zm0 5h16v2H4zm0 5h10v2H4z',
};

/** Pages that don't fit in the tab bar on phones. */
const PHONE_LINKS: [string, string, ReactNode][] = [
  ['/discover/movie', 'Discover', <I key="d" d={ICONS.discover} />],
  ['/watchlist', 'Watchlist', <IBookmark key="w" />],
  ['/favorites', 'Favorites', <IHeart key="f" />],
  ['/collections', 'Collections', <IEpisodes key="c" />],
  ['/requests', 'Requests', <IDownload key="r" />],
];

export function UserMenu() {
  const { session, signOut } = useAuth();
  const theme = useTheme();
  const trailers = useTrailersOn();
  const [open, setOpen] = useState(false);
  const [qc, setQc] = useState(false);
  const [code, setCode] = useState('');
  const [qcMsg, setQcMsg] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 60 * 60_000 });
  const admin = !!me.data?.Policy?.IsAdministrator;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const go = (hash: string) => {
    setOpen(false);
    window.open(classicUrl(hash), '_blank', 'noopener');
  };

  const authorize = async (e: React.FormEvent) => {
    e.preventDefault();
    setQcMsg('');
    try {
      await api.quickConnectAuthorize(code.trim());
      setQcMsg('Device signed in.');
      setCode('');
    } catch {
      setQcMsg('That code did not work.');
    }
  };

  return (
    <div className="nav__user" ref={ref}>
      <button className="avatar" onClick={() => setOpen((o) => !o)} aria-label="Account" aria-expanded={open}>
        {session?.userName?.[0]?.toUpperCase() ?? '?'}
      </button>
      {open && (
        <div className="umenu">
          <div className="umenu__name">{session?.userName}</div>
          {qc ? (
            <form className="umenu__qc" onSubmit={authorize}>
              <p>Enter the code shown on the device you want to sign in.</p>
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" placeholder="Code" autoFocus />
              <div className="umenu__row">
                <button type="button" className="btn" onClick={() => (setQc(false), setQcMsg(''))}>
                  Back
                </button>
                <button className="btn btn--grad" disabled={!code.trim()}>
                  Authorize
                </button>
              </div>
              {qcMsg && <p className="umenu__msg">{qcMsg}</p>}
            </form>
          ) : (
            <>
              {theme !== 'vig' && (
                <div className="phone-only">
                  {/* pages that don't fit in the tab bar */}
                  {PHONE_LINKS.map(([to, label, icon]) => (
                    <Link key={to} to={to} className="umenu__item" onClick={() => setOpen(false)}>
                      {icon} {label}
                    </Link>
                  ))}
                  <div className="umenu__sep" />
                </div>
              )}
              <button className="umenu__item" onClick={() => go(`/userprofile?userId=${session?.userId}`)}>
                <I d={ICONS.profile} /> Profile
              </button>
              <button className="umenu__item" onClick={() => go('/mypreferencesmenu')}>
                <I d={ICONS.settings} /> Settings
              </button>
              <button className="umenu__item" onClick={() => go(admin ? '/configurationpage?name=Jellyfin%20Enhanced' : '/home')}>
                <I d={ICONS.tune} /> Jellyfin Enhanced
              </button>
              {admin && (
                <>
                  <div className="umenu__sep" />
                  <button className="umenu__item" onClick={() => go('/dashboard')}>
                    <I d={ICONS.dash} /> Dashboard
                  </button>
                  <button className="umenu__item" onClick={() => go('/metadata')}>
                    <I d={ICONS.meta} /> Metadata Manager
                  </button>
                </>
              )}
              <div className="umenu__sep" />
              <Link to="/party" className="umenu__item" onClick={() => setOpen(false)}>
                <IParty /> Watch Party
              </Link>
              {canHover && (
                <button className="umenu__item" role="switch" aria-checked={trailers} onClick={() => setTrailers(!trailers)}>
                  <I d={ICONS.trailer} /> Trailers on hover: {trailers ? 'On' : 'Off'}
                </button>
              )}
              <button className="umenu__item" onClick={() => setQc(true)}>
                <I d={ICONS.qc} /> Quick Connect
              </button>
              <button className="umenu__item" onClick={() => go('/home')}>
                <I d={ICONS.classic} /> Classic Jellyfin
              </button>
              <button className="umenu__item" onClick={() => signOut()}>
                <I d={ICONS.out} /> Sign Out
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
