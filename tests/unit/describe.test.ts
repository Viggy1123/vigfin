import { describe as group, expect, it } from 'vitest';
import type { Item } from '../../src/api/jellyfin';
import { describe, matchDescription, tmdbFilters } from '../../src/lib/describe';
import { picksFor, related, seedsFrom } from '../../src/lib/related';
import { youtubeId } from '../../src/lib/trailers';

const NOW = 2026;
const parse = (q: string) => describe(q, NOW);

group('understanding a description', () => {
  it.each([
    ['90s heist movies', '1990s · Heist · Movies'],
    ["heist movies from the '90s", '1990s · Heist · Movies'],
    ['heist movies from the 1990s', '1990s · Heist · Movies'],
    ['nineties sci-fi', '1990s · Science Fiction'],
    ['late 80s action', '1986 to 1989 · Action'],
    ['horror films from 1994-1999', '1994 to 1999 · Horror · Movies'],
    ['westerns before 1970', 'Before 1970 · Western'],
    ['comedies since 2015', 'Since 2015 · Comedy'],
    ['funny shows under 30 minutes', 'Comedy · Under 30 min · Shows'],
    ['a movie under an hour and a half', 'Under 90 min · Movies'],
    ['movies longer than 2 hours', 'Over 2 hours · Movies'],
    ["space movies I haven't seen", 'Space · Not watched yet · Movies'],
    ['unwatched romcoms', 'Romance · Comedy · Not watched yet'],
    ['best thrillers with a twist', 'Thriller · Plot twist · Highly rated'],
    ['scary movies based on a true story', 'Horror · True story · Movies'],
    ['world war 2 dramas', 'Drama · World War II'],
    ['new crime series', 'New · Crime · Shows'],
    ['comedies with tom hanks', 'Comedy · With Tom Hanks'],
    ['90s movies starring keanu reeves', '1990s · With Keanu Reeves · Movies'],
    ['movies like heat', 'Like Heat · Movies'],
  ])('%s', (q, labels) => {
    const d = parse(q);
    expect(d.labels.join(' · ')).toBe(labels);
    expect(d.words).toEqual([]);
  });
  it('keeps words it does not know', () => expect(parse('90s movies about surfing').words).toEqual(['surfing']));
  it.each(['The Martian', 'Friends', 'Blade Runner 2049', 'Inception'])('%s is a title, not a description', (q) => expect(parse(q).understood).toBe(false));
});

const mk = (Name: string, ProductionYear: number, Genres: string[], Tags: string[], o: Partial<Item> = {}): Item => ({ Id: Name, Name, Type: 'Movie', ProductionYear, Genres, Tags, CommunityRating: 7, RunTimeTicks: 110 * 600_000_000, ...o });
const LIB = [
  mk('Heat', 1995, ['Crime', 'Drama'], ['heist', 'bank robbery', 'detective'], { CommunityRating: 7.9 }),
  mk('Point Break', 1991, ['Action', 'Crime'], ['bank robbery', 'surfing', 'fbi']),
  mk("Ocean's Eleven", 2001, ['Crime'], ['heist', 'casino'], { CommunityRating: 7.4 }),
  mk('Casino', 1995, ['Crime', 'Drama'], ['casino', 'mafia'], { RunTimeTicks: 179 * 600_000_000 }),
  mk('Baby Driver', 2017, ['Action', 'Crime'], ['heist', 'getaway driver']),
  mk('Inside Man', 2006, ['Crime', 'Drama'], ['heist', 'bank robbery', 'hostage']),
  mk('The Town', 2010, ['Crime', 'Drama'], ['heist', 'bank robbery', 'boston']),
  mk('The Martian', 2015, ['Science Fiction'], ['mars', 'survival'], { Overview: 'An astronaut stranded on Mars must grow potatoes to survive.' }),
  mk('Gravity', 2013, ['Science Fiction'], ['space', 'survival'], { Overview: 'Two astronauts are adrift.', UserData: { Played: true } }),
  mk('Superbad', 2007, ['Comedy'], ['high school'], { Overview: 'Two friends grow apart.' }),
  mk('Money Heist', 2017, ['Crime'], ['heist'], { Type: 'Series', EndDate: '2021-12-03', RunTimeTicks: 50 * 600_000_000 }),
  mk('Long Runner', 1989, ['Comedy'], ['sitcom'], { Type: 'Series', Status: 'Continuing', RunTimeTicks: 22 * 600_000_000 }),
];
const find = (q: string, cast?: string[]) => matchDescription(LIB, parse(q), cast && new Set(cast), NOW).map((i) => i.Name);

group('finding what fits', () => {
  it('needs every part to fit', () => expect(find('90s heist movies').sort()).toEqual(['Heat', 'Point Break']));
  it('knows shows run for years', () => {
    expect(find('90s shows')).toEqual(['Long Runner']);
    expect(find('new shows')).toEqual([]);
  });
  it('leaves out what was watched', () => expect(find("space movies i haven't seen")).toEqual(['The Martian']));
  it('goes by length', () => expect(find('crime movies over 2 and a half hours')).toEqual(['Casino']));
  it('puts the best rated first when asked', () => expect(find('best crime movies')).toEqual(['Heat', "Ocean's Eleven"]));
  it('finds a plot told in plain words', () => expect(find('guy who grows potatoes on mars')).toEqual(['The Martian']));
  it('needs words it does not know to be there', () => {
    expect(find('90s movies about surfing')).toEqual(['Point Break']);
    expect(find('90s movies about knitting')).toEqual([]);
  });
  it('goes by cast, and finds nothing for someone unknown', () => {
    expect(find('90s movies with robert de niro', ['Heat', 'Casino', 'The Town']).sort()).toEqual(['Casino', 'Heat']);
    expect(find('movies with nobody known')).toEqual([]);
  });
});

group('asking TMDB for the same', () => {
  const today = new Date('2026-12-24T12:00:00Z');
  it('turns a description into filters', () =>
    expect(tmdbFilters(parse('90s heist comedies'), 'Movie', [[1, 2]], today)).toEqual({ genre: '35', keywords: '1|2', primaryReleaseDateGte: '1990-01-01', primaryReleaseDateLte: '1999-12-31', voteCountGte: 50, sortBy: 'vote_count.desc' }));
  it('never asks for less than was described', () => {
    expect(tmdbFilters(parse('90s heist movies'), 'Movie', [[]], today)).toBeNull();
    expect(tmdbFilters(parse('90s heist movies'), 'Series', [[1]], today)).toBeNull();
    expect(tmdbFilters(parse('horror'), 'Series', [], today)).toBeNull(); // TMDB has no such genre for shows
    expect(tmdbFilters(parse('comedies with tom hanks'), 'Movie', [], today)).toBeNull();
  });
  it('does not offer what is not out yet', () => expect(tmdbFilters(parse('new horror'), 'Movie', [], today)?.primaryReleaseDateLte).toBe('2026-12-24'));
});

group('because you watched', () => {
  const by = (n: string) => LIB.find((i) => i.Name === n)!;
  const seen = (...names: string[]) => names.map((Id) => ({ Id, Name: Id, Type: 'Movie' }) as Item);
  it('puts shared rare tags before a shared genre', () => {
    const names = related(LIB, by('Heat')).map((i) => i.Name);
    expect(names.slice(0, 2).sort()).toEqual(['Inside Man', 'The Town']);
    expect(names).not.toContain('Superbad');
  });
  it('listens to TMDB recommendations', () => {
    const lib = LIB.map((i) => (i.Name === 'Superbad' ? { ...i, ProviderIds: { Tmdb: '9' } } : i));
    expect(related(lib, lib[0], ['movie:9']).map((i) => i.Name)).toContain('Superbad');
    expect(related(lib, lib[0], ['tv:9']).map((i) => i.Name)).not.toContain('Superbad');
  });
  it('skips titles with little company, and counts a show once', () => {
    const watched = [...seen('Superbad', 'Heat'), { Id: 'e1', SeriesId: 'Money Heist' }, { Id: 'e2', SeriesId: 'Money Heist' }] as Item[];
    expect(seedsFrom(LIB, watched, 3).map((i) => i.Name)).toEqual(['Heat', 'Money Heist']);
  });
  it('never repeats a title or offers a watched one', () => {
    const watched = seen('Heat', "Ocean's Eleven");
    const rows = picksFor(LIB, watched, [{ seed: by('Heat') }, { seed: by("Ocean's Eleven") }]).map((r) => r.map((i) => i.Name));
    const all = rows.flat();
    expect(new Set(all).size).toBe(all.length);
    expect(all).not.toContain('Heat');
    expect(all).not.toContain("Ocean's Eleven");
  });
});

it.each([
  ['https://www.youtube.com/watch?v=abcdefgh_-1', 'abcdefgh_-1'],
  ['https://youtu.be/abcdefgh001?t=3', 'abcdefgh001'],
  ['https://www.youtube.com/watch?app=x&v=abcdefgh001&t=1', 'abcdefgh001'],
  ['https://vimeo.com/123', undefined],
])('trailer id of %s', (u, id) => expect(youtubeId(u)).toBe(id));
