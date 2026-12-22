import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { session } from '../../api/jellyfin';
import { seerr } from '../../api/seerr';
import { useSeerrUser } from '../../lib/useSeerr';
import { useAutoFocus } from '../focus';
import { Keyboard, RequestableCard, Row, Spinner, type Focused } from '../ui';
import { Hero, useRestingFocus } from './Home';

const ROWS = [
  { id: 'trending', title: 'Trending', fn: () => seerr.trending() },
  { id: 'movies', title: 'Popular Movies', fn: () => seerr.movies() },
  { id: 'tv', title: 'Popular TV Shows', fn: () => seerr.tv() },
  { id: 'upcoming-movies', title: 'Coming Soon', fn: () => seerr.upcomingMovies() },
];

function DRow({ id, title, fn, onFocus }: (typeof ROWS)[number] & { onFocus: (f: Focused) => void }) {
  const q = useQuery({ queryKey: ['seerr', 'discover', id], queryFn: fn, staleTime: 30 * 60_000 });
  const list = (q.data?.results ?? []).filter((r) => r.mediaType !== 'person');
  if (!q.isLoading && !list.length) return null;
  return (
    <Row id={id} title={title} kind="poster" loading={q.isLoading}>
      {list.map((r) => (
        <RequestableCard key={r.mediaType + r.id} r={r} fid={`${id}:${r.mediaType}${r.id}`} onFocus={onFocus} />
      ))}
    </Row>
  );
}

export default function Discover() {
  const me = useSeerrUser();
  if (me.isLoading) return <Spinner />;
  if (me.error) return <p className="note">Can't reach Seerr right now.</p>;
  return me.data ? <Rows /> : <Connect />;
}

function Rows() {
  const [f, onFocus] = useRestingFocus();
  const first = useQuery({ queryKey: ['seerr', 'discover', 'trending'], queryFn: ROWS[0].fn, staleTime: 30 * 60_000 });
  useAutoFocus(!first.isLoading);
  return (
    <>
      <Hero f={f} />
      <div className="rows">
        <div data-scroll="top" className="scroller">
          {ROWS.map((r) => (
            <DRow key={r.id} {...r} onFocus={onFocus} />
          ))}
        </div>
      </div>
    </>
  );
}

/** Quick Connect signs in to Jellyfin only; Seerr needs the password once. */
function Connect() {
  const qc = useQueryClient();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  useAutoFocus();
  const go = async () => {
    setErr('');
    try {
      await seerr.login(session().userName, pw);
      await qc.invalidateQueries({ queryKey: ['seerr'] });
    } catch {
      setErr('That password did not work.');
    }
  };
  return (
    <div className="login login--in">
      <div className="login__box">
        <h1>Connect requests</h1>
        <p>Enter the Jellyfin password for {session().userName} once to browse and request new titles.</p>
        <div className="field field--on">{pw ? '•'.repeat(pw.length) : <i>Password</i>}</div>
        {err && <p className="err">{err}</p>}
        <Keyboard secure value={pw} onChange={setPw} onDone={go} doneLabel="Connect" />
      </div>
    </div>
  );
}
