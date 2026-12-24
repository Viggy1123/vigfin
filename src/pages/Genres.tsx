import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, imageUrl, jf, type Item } from '../api/jellyfin';
import { PosterCard } from '../components/Cards';
import { Img } from '../components/Img';
import { Spinner } from '../components/Status';
import { ItemGrid } from './Library';

const NONE = 'No genre';

/** Every movie with just its genres, rating and a backdrop tag (one light request). */
function useMovieGenres() {
  return useQuery({
    queryKey: ['jf', 'movieGenres'],
    staleTime: 5 * 60_000,
    queryFn: () =>
      api.items({ includeItemTypes: 'Movie', recursive: true, fields: 'Genres', enableImageTypes: 'Backdrop', imageTypeLimit: 1, enableUserData: false, enableTotalRecordCount: false }),
  });
}

/** Genre -> movies, biggest genres first; movies without any genre listed separately. */
function useGenreIndex() {
  const q = useMovieGenres();
  return useMemo(() => {
    const map = new Map<string, Item[]>();
    const none: Item[] = [];
    for (const it of q.data?.Items ?? []) {
      if (!it.Genres?.length) none.push(it);
      for (const g of it.Genres ?? []) {
        const list = map.get(g);
        if (list) list.push(it);
        else map.set(g, [it]);
      }
    }
    const genres = [...map.entries()].sort((a, b) => b[1].length - a[1].length);
    return { loading: q.isLoading, genres, none };
  }, [q.data, q.isLoading]);
}

const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

/** Genre tiles (backdrop of the best rated movie in it), plus a heads-up about movies with no genre. */
export function GenreTiles() {
  const { loading, genres, none } = useGenreIndex();
  if (loading) return <Spinner />;
  return (
    <>
      <div className="holtiles holtiles--wrap">
        {genres.map(([g, items]) => {
          const best = [...items].filter((i) => i.BackdropImageTags?.length).sort((a, b) => (b.CommunityRating ?? 0) - (a.CommunityRating ?? 0))[0];
          return (
            <Link key={g} to={`/genre/${encodeURIComponent(g)}`} className="holtile genretile" style={{ background: `hsl(${hue(g)} 45% 28%)` }}>
              {best && <Img src={imageUrl(best.Id, 'Backdrop', { tag: best.BackdropImageTags![0], width: 400, index: 0 })} alt="" />}
              <span className="holtile__t">{g}</span>
              <span className="genretile__n">{items.length}</span>
            </Link>
          );
        })}
      </div>
      {none.length > 0 && (
        <p className="search__none genre__missing">
          {none.length} movie{none.length > 1 ? 's have' : ' has'} no genre yet. <Link className="pm__link" to={`/genre/${encodeURIComponent(NONE)}`}>See and fix them</Link>
        </p>
      )}
    </>
  );
}

/** Movies in one genre, or the movies missing genres with a button to fetch their metadata again. */
export default function Genre() {
  const { name = '' } = useParams();
  if (name === NONE) return <MissingGenres />;
  return (
    <div className="page">
      <div className="page__head">
        <h1>{name}</h1>
      </div>
      <ItemGrid keyBase={['genre', name]} query={{ includeItemTypes: 'Movie', recursive: true, genres: name, sortBy: 'CommunityRating,SortName', sortOrder: 'Descending' }} />
    </div>
  );
}

function MissingGenres() {
  const { loading, none } = useGenreIndex();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 10 * 60_000 });
  const admin = !!me.data?.Policy?.IsAdministrator;
  const qc = useQueryClient();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  // a full metadata refresh fills in empty fields (genres included) from TMDB without overwriting anything
  const refresh = async () => {
    setState('busy');
    for (const it of none)
      await jf(`/Items/${it.Id}/Refresh`, { method: 'POST', query: { metadataRefreshMode: 'FullRefresh', imageRefreshMode: 'Default', replaceAllMetadata: false, replaceAllImages: false } }).catch(() => {});
    setState('done');
    setTimeout(() => qc.invalidateQueries({ queryKey: ['jf', 'movieGenres'] }), 15_000);
  };
  if (loading) return <Spinner />;
  return (
    <div className="page">
      <div className="page__head">
        <h1>Movies with no genre</h1>
      </div>
      {!none.length ? (
        <p className="search__none">Every movie has a genre.</p>
      ) : (
        <>
          {admin && (
            <div className="actions">
              <button className="btn btn--grad" onClick={refresh} disabled={state !== 'idle'}>
                {state === 'busy' ? 'Asking the server...' : state === 'done' ? 'Refreshing on the server, check back in a minute' : `Fetch metadata for ${none.length} movie${none.length > 1 ? 's' : ''}`}
              </button>
            </div>
          )}
          <div className="cgrid">{none.map((it) => <PosterCard key={it.Id} it={it} />)}</div>
        </>
      )}
    </div>
  );
}
