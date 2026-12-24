import { Link, Navigate, useParams } from 'react-router-dom';
import { SeerrCard } from '../components/Cards';
import { ErrorState, Spinner } from '../components/Status';
import { HOLIDAYS, nextHoliday, useHoliday } from '../lib/holidays';
import { SeerrConnect, useSeerrUser } from '../lib/useSeerr';

/** Themed collection (Christmas, Halloween...): what's on the server, then what can be requested. */
export function Holiday() {
  const { key } = useParams();
  const h = HOLIDAYS.find((x) => x.key === key);
  const me = useSeerrUser();
  const d = useHoliday(h, !!me.data);
  if (!h) return <Navigate to="/holidays" replace />;
  if (me.isLoading) return <Spinner />;
  if (!me.data) return <div className="page"><SeerrConnect /></div>;
  return (
    <div className="page">
      <div className="page__head">
        <h1>
          {h.icon} {h.title}
        </h1>
      </div>
      {d.loading ? (
        <Spinner />
      ) : d.error ? (
        <ErrorState error={d.error} retry={d.retry} />
      ) : d.noKeywords ? (
        <p className="search__none">Seerr couldn't find this theme on TMDB.</p>
      ) : (
        <>
          <h2 className="hol__h">On your server <small>{d.have.length}</small></h2>
          {d.have.length ? (
            <div className="cgrid">{d.have.map((r) => <SeerrCard key={r.id} r={r} toServer />)}</div>
          ) : (
            <p className="search__none">None yet. Request some below.</p>
          )}
          <h2 className="hol__h">Request more <small>{d.missing.length}</small></h2>
          <div className="cgrid">{d.missing.map((r) => <SeerrCard key={r.id} r={r} />)}</div>
          {d.more && (
            <button className="btn hol__more" onClick={d.more} disabled={d.loadingMore}>
              {d.loadingMore ? 'Loading...' : 'Load more'}
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Big tiles for every themed collection, in calendar order starting from the next holiday. */
export function HolidayTiles({ wrap = false }: { wrap?: boolean }) {
  const next = nextHoliday();
  const i = HOLIDAYS.indexOf(next);
  const list = [...HOLIDAYS.slice(i), ...HOLIDAYS.slice(0, i)];
  return (
    <div className={`holtiles${wrap ? ' holtiles--wrap' : ''}`}>
      {list.map((h) => (
        <Link key={h.key} to={`/holiday/${h.key}`} className="holtile" style={{ background: `linear-gradient(135deg, ${h.bg[0]}, ${h.bg[1]})` }}>
          <span className="holtile__icon">{h.icon}</span>
          <span className="holtile__t">{h.title.replace(/ movies$/, '')}</span>
          {h === next && <span className="holtile__now">Up next</span>}
        </Link>
      ))}
    </div>
  );
}

export function Holidays() {
  return (
    <div className="page">
      <div className="page__head">
        <h1>Holiday collections</h1>
      </div>
      <HolidayTiles wrap />
    </div>
  );
}
export default Holiday;
