import type { BecauseRow, SmartSearch } from '../../smart/smart';
import { authHeader, HttpError, session } from './jellyfin';

// The picks service in the Vigfin container (smart/). The Seerr cookie goes along by itself.

async function ask<T>(path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(`/smart/${path}`, { headers: { Authorization: authHeader(session().token) }, signal });
  if (!r.ok) throw new HttpError(r.status, `Picks ${r.status}`);
  return r.json();
}
export const smart = {
  because: () => ask<BecauseRow[]>('because'),
  search: (q: string, signal?: AbortSignal) => ask<SmartSearch>(`search?q=${encodeURIComponent(q)}`, signal),
};
