import { useQuery } from '@tanstack/react-query';
import { seerr, tmdbImg, type SeerrDetails } from '../api/seerr';
import { useSeerrUser } from '../lib/useSeerr';

const REGION = 'US';

export function ProvidersBox({ details, quiet }: { details?: SeerrDetails; /** nothing to show when it streams nowhere */ quiet?: boolean }) {
  const wp = details?.watchProviders?.find((w) => w.iso_3166_1 === REGION);
  const list = wp?.flatrate ?? [];
  if (quiet && !list.length) return null;
  return (
    <div className="providers">
      {list.length ? (
        <>
          <span className="providers__label">Streaming on</span>
          <div className="providers__list">
            {list.map((p) => (
              <a key={p.id} href={wp?.link} target="_blank" rel="noreferrer" title={p.name}>
                <img src={tmdbImg(p.logoPath, 'w185')} alt={p.name} width={36} height={36} loading="lazy" />
              </a>
            ))}
          </div>
        </>
      ) : (
        <span className="providers__label">{details ? 'Not available on any streaming services in the United States' : 'Checking streaming services...'}</span>
      )}
    </div>
  );
}

/** Streaming availability for a library item, looked up through Seerr by TMDB id. */
export function LibraryProviders({ tmdbId, type }: { tmdbId?: string; type: 'movie' | 'tv' }) {
  const me = useSeerrUser();
  const d = useQuery({
    queryKey: ['seerr', type, Number(tmdbId)],
    queryFn: () => (type === 'tv' ? seerr.tvShow(tmdbId!) : seerr.movie(tmdbId!)),
    enabled: !!tmdbId && !!me.data,
    staleTime: 60 * 60_000,
  });
  if (!tmdbId || !me.data) return null;
  return <ProvidersBox details={d.data} quiet />;
}
