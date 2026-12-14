import { seerr, type Paged, type SeerrResult } from '../api/seerr';

export type Feed = { title: string; fn: (page: number) => Promise<Paged<SeerrResult>>; only?: 'movie' | 'tv' };
/** Every Seerr discover row that can be expanded into an endless grid. */
export const FEEDS: Record<string, Feed> = {
  'trending-movie': { title: 'Trending movies this week', fn: seerr.trending, only: 'movie' },
  'trending-tv': { title: 'Trending shows this week', fn: seerr.trending, only: 'tv' },
  trending: { title: 'Trending', fn: seerr.trending },
  movies: { title: 'Popular movies', fn: seerr.movies },
  tv: { title: 'Popular shows', fn: seerr.tv },
  'upcoming-movies': { title: 'Upcoming movies', fn: seerr.upcomingMovies },
  'upcoming-tv': { title: 'Upcoming shows', fn: seerr.upcomingTv },
};

const f = (type: 'movies' | 'tv', filters: Record<string, string | number>) => (page: number) => seerr.discoverFiltered(type, filters, page);
const TOP = { sortBy: 'vote_average.desc', voteCountGte: 1500 };
// streaming services (TMDB watch provider ids, US availability)
const SERVICES: [string, string, number][] = [['netflix', 'Netflix', 8], ['disney', 'Disney+', 337], ['prime', 'Prime Video', 9], ['apple', 'Apple TV+', 350], ['max', 'Max', 1899], ['hulu', 'Hulu', 15]];
const MOVIE_GENRES: [string, number][] = [['Action', 28], ['Comedy', 35], ['Animation', 16], ['Sci-Fi', 878], ['Horror', 27], ['Thriller', 53], ['Family', 10751], ['Romance', 10749], ['Documentaries', 99]];
const TV_GENRES: [string, number][] = [['Action & Adventure', 10759], ['Comedy', 35], ['Drama', 18], ['Sci-Fi & Fantasy', 10765], ['Animation', 16], ['Crime', 80], ['Reality', 10764], ['Documentaries', 99]];

/** Discover page sections, in order, per type. */
export const MOVIE_ROWS: string[] = ['trending-movie', 'movies', 'upcoming-movies', 'top-movies'];
export const TV_ROWS: string[] = ['trending-tv', 'tv', 'upcoming-tv', 'top-tv'];
FEEDS['top-movies'] = { title: 'Top rated movies', fn: f('movies', TOP) };
FEEDS['top-tv'] = { title: 'Top rated shows', fn: f('tv', TOP) };
for (const [k, name, id] of SERVICES) {
  const sv = { watchProviders: id, watchRegion: 'US' };
  FEEDS[`${k}-movies`] = { title: `Movies on ${name}`, fn: f('movies', sv) };
  FEEDS[`${k}-tv`] = { title: `Shows on ${name}`, fn: f('tv', sv) };
}
// interleave services and genres so the page has variety as you scroll
for (let i = 0; i < Math.max(SERVICES.length, MOVIE_GENRES.length); i++) {
  if (SERVICES[i]) MOVIE_ROWS.push(`${SERVICES[i][0]}-movies`);
  if (MOVIE_GENRES[i]) {
    const [name, id] = MOVIE_GENRES[i];
    FEEDS[`genre-movie-${id}`] = { title: `${name} movies`.replace('Documentaries movies', 'Documentaries'), fn: (page) => seerr.genre('movies', id, page) };
    MOVIE_ROWS.push(`genre-movie-${id}`);
  }
}
for (let i = 0; i < Math.max(SERVICES.length, TV_GENRES.length); i++) {
  if (SERVICES[i]) TV_ROWS.push(`${SERVICES[i][0]}-tv`);
  if (TV_GENRES[i]) {
    const [name, id] = TV_GENRES[i];
    FEEDS[`genre-tv-${id}`] = { title: name === 'Documentaries' ? 'Docuseries' : `${name} shows`, fn: (page) => seerr.genre('tv', id, page) };
    TV_ROWS.push(`genre-tv-${id}`);
  }
}

