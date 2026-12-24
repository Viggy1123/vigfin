import { useBecause } from '../lib/useCatalog';
import { LandscapeCard, PosterCard } from './Cards';
import { Row } from './Row';

/** One "Because you watched" row. Place inside WhenNear: it looks through the whole library. */
export default function BecauseYouWatched({ n, kind = 'land' }: { n: number; kind?: 'land' | 'poster' }) {
  const { seed, items, loading } = useBecause(n);
  if (!loading && !items?.length) return null;
  const Card = kind === 'land' ? LandscapeCard : PosterCard;
  return (
    // the row remembers how far it was scrolled by its title
    <Row title={seed ? `Because you watched ${seed.Name}` : 'Because you watched'} kind={kind} loading={!items}>
      {items?.map((it) => <Card key={it.Id} it={it} />)}
    </Row>
  );
}
