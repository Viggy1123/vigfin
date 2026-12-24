import type { QueryClient } from '@tanstack/react-query';

/** Everything on screen that shows watched ticks, resume positions, favorites or the watchlist. */
const USER_DATA = ['resume', 'nextup', 'favorites', 'watchlist', 'library', 'collection', 'collections', 'genre', 'latest', 'seasons', 'episodes', 'item', 'tv', 'watched'];

/** Call after changing any of that, so no page keeps showing the old state. Only what is on screen loads again right away. */
export function refreshUserData(qc: QueryClient) {
  for (const k of USER_DATA) qc.invalidateQueries({ queryKey: [k] });
}
