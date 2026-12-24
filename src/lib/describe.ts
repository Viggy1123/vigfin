import type { Item } from '../api/jellyfin';
import { plain } from './search';

// Search by description: "90s heist movies", "funny shows under 30 minutes", "space movies I haven't seen".
// Plain word matching against what Jellyfin knows about each title. No AI service, nothing leaves the server.

interface Genre {
  label: string;
  re: RegExp;
  /** what Jellyfin may call it, depending on where the details came from */
  names: string[];
  /** TMDB genre ids */
  movie?: number;
  tv?: number;
}
const g = (label: string, re: RegExp, names: string[], movie?: number, tv?: number): Genre => ({ label, re, names, movie, tv });
export const GENRES: Genre[] = [
  g('Science Fiction', /\b(sci ?fi|science fiction|scifi)\b/g, ['Science Fiction', 'Sci-Fi', 'Sci-Fi & Fantasy'], 878, 10765),
  g('Romance', /\b(rom ?coms?|romantic|romances?|love story|love stories)\b/g, ['Romance'], 10749),
  g('Comedy', /\b(rom ?coms?|comed(y|ies)|funny|hilarious|sitcoms?)\b/g, ['Comedy'], 35, 35),
  g('Horror', /\b(horrors?|scary|spooky|creepy)\b/g, ['Horror'], 27),
  g('Action', /\baction( packed)?\b/g, ['Action', 'Action & Adventure', 'Action/Adventure'], 28, 10759),
  g('Adventure', /\badventures?\b/g, ['Adventure', 'Action & Adventure', 'Action/Adventure'], 12, 10759),
  g('Animation', /\b(animations?|animated|cartoons?|anime)\b/g, ['Animation', 'Anime'], 16, 16),
  g('Documentary', /\b(documentar(y|ies)|docs?|docuseries)\b/g, ['Documentary'], 99, 99),
  g('Thriller', /\b(thrillers?|suspense(ful)?)\b/g, ['Thriller', 'Suspense'], 53),
  g('Mystery', /\b(myster(y|ies)|whodunn?its?)\b/g, ['Mystery'], 9648, 9648),
  g('Crime', /\bcrimes?\b/g, ['Crime'], 80, 80),
  g('Drama', /\bdramas?\b/g, ['Drama'], 18, 18),
  g('Fantasy', /\bfantas(y|ies)\b/g, ['Fantasy', 'Sci-Fi & Fantasy'], 14, 10765),
  g('Family', /\b(family( friendly)?|kids?|children|childrens)\b/g, ['Family', 'Kids', 'Children'], 10751, 10751),
  g('Western', /\b(westerns?|cowboys?)\b/g, ['Western'], 37, 37),
  g('History', /\b(histor(y|ical)|period pieces?)\b/g, ['History'], 36),
  g('Music', /\b(musicals?|music)\b/g, ['Music', 'Musical'], 10402),
  g('Reality', /\breality\b/g, ['Reality', 'Reality TV'], undefined, 10764),
  // last: "world war 2" is a theme of its own
  g('War', /\bwar\b/g, ['War', 'War & Politics'], 10752, 10768),
];

export interface Theme {
  label: string;
  /** finds it in what was typed, and in a title's tags, name and summary */
  re: RegExp;
  /** TMDB keyword names, matched exactly */
  keywords: string[];
}
const t = (label: string, re: RegExp, ...keywords: string[]): Theme => ({ label, re, keywords });
export const THEMES: Theme[] = [
  t('True story', /\b(based on (a )?true (story|stories|events)|true (story|stories)|biograph(y|ies|ical)|biopics?)\b/g, 'based on true story', 'biography'),
  t('Based on a book', /\b(based on (a )?(novel|book)s?( or book)?|book adaptations?)\b/g, 'based on novel or book'),
  t('World War II', /\b(world war (ii|2|two)|ww ?(ii|2)|second world war|nazis?)\b/g, 'world war ii'),
  t('Vietnam War', /\bvietnam( war)?\b/g, 'vietnam war'),
  t('Heist', /\b(heists?|robber(y|ies|s)?|bank robbers?|thie(f|ves)|theft)\b/g, 'heist', 'bank robbery', 'robbery'),
  t('Time travel', /\b(time (travel(l?ers?|l?ing)?|loops?|machines?))\b/g, 'time travel', 'time loop'),
  t('Space', /\b((outer )?space( travel)?|spaceships?|spacecrafts?|astronauts?|galax(y|ies))\b/g, 'space', 'space travel', 'astronaut', 'outer space'),
  t('Aliens', /\b(aliens?|extraterrestrials?|ufos?)\b/g, 'alien', 'alien invasion', 'extraterrestrial'),
  t('Zombies', /\b(zombies?|undead)\b/g, 'zombie', 'zombie apocalypse'),
  t('Vampires', /\bvampires?\b/g, 'vampire'),
  t('Werewolves', /\bwerewol(f|ves)\b/g, 'werewolf'),
  t('Haunted', /\b(ghosts?|haunt(ed|ing)s?( houses?)?|paranormal|possessed|exorcisms?)\b/g, 'ghost', 'haunted house', 'paranormal', 'exorcism'),
  t('Magic', /\b(magic(al)?|wizards?|witch(es|craft)?|sorcer(er|ers|y))\b/g, 'magic', 'witch', 'wizard'),
  t('Superheroes', /\b(super ?hero(es)?|super ?powers?|comic ?books?)\b/g, 'superhero', 'super power', 'based on comic'),
  t('Spies', /\b(spy|spies|espionage|secret agents?|cia)\b/g, 'spy', 'espionage', 'secret agent'),
  t('Mafia', /\b(mafia|mob|mobsters?|gangsters?|organized crime)\b/g, 'mafia', 'gangster', 'organized crime'),
  t('Serial killers', /\b(serial killers?|slashers?)\b/g, 'serial killer', 'slasher'),
  t('Hitmen', /\b(hit ?m[ae]n|assassins?)\b/g, 'hitman', 'assassin'),
  t('Detectives', /\b(detectives?|private (eye|investigator)s?|murder myster(y|ies))\b/g, 'detective', 'private detective'),
  t('Cops', /\b(cops?|police|fbi)\b/g, 'police', 'cop', 'fbi'),
  t('Courtroom', /\b(court ?rooms?|lawyers?|trials?|legal)\b/g, 'courtroom', 'lawyer', 'trial'),
  t('Prison', /\b(prisons?|jails?|prisoners?|inmates?)\b/g, 'prison', 'prison escape'),
  t('Drugs', /\b(drugs?|cartels?|drug deal(ers?|ing)?)\b/g, 'drugs', 'drug dealer', 'drug cartel'),
  t('Dinosaurs', /\bdinosaurs?\b/g, 'dinosaur'),
  t('Monsters', /\b(monsters?|creatures?|kaiju)\b/g, 'monster', 'giant monster', 'creature'),
  t('Robots and AI', /\b(robots?|androids?|cyborgs?|artificial intelligence|a ?i)\b/g, 'robot', 'android', 'artificial intelligence (a.i.)'),
  t('Hackers', /\b(hack(ers?|ing)|computers?)\b/g, 'hacker', 'computer'),
  t('Post-apocalyptic', /\b((post )?apocalyp(se|tic)|end of the world)\b/g, 'post-apocalyptic future', 'apocalypse'),
  t('Dystopia', /\bdystopian?s?\b/g, 'dystopia'),
  t('Survival', /\b(surviv(al|e|ing|ors?)|stranded)\b/g, 'survival'),
  t('Disaster', /\b(disasters?|earthquakes?|tsunamis?|tornado(e?s)?|volcano(e?s)?)\b/g, 'disaster', 'disaster movie', 'natural disaster'),
  t('Pirates', /\bpirates?\b/g, 'pirate'),
  t('Treasure', /\btreasures?( hunt(ers?|ing)?)?\b/g, 'treasure', 'treasure hunt'),
  t('Medieval', /\b(medieval|knights?|middle ages)\b/g, 'middle ages', 'knight'),
  t('Dragons', /\bdragons?\b/g, 'dragon'),
  t('Martial arts', /\b(martial arts?|kung fu|karate|samurais?|ninjas?)\b/g, 'martial arts', 'kung fu', 'samurai', 'ninja'),
  t('Boxing', /\b(boxing|boxers?)\b/g, 'boxing', 'boxer'),
  t('Sports', /\b(sports?|football|basketball|baseball|soccer|hockey)\b/g, 'sports', 'american football', 'basketball', 'baseball'),
  t('Cars and racing', /\b(car ?(chases?|racing|races?)|cars|street racing|racing)\b/g, 'car race', 'street race', 'car chase'),
  t('Road trip', /\broad ?trips?\b/g, 'road trip'),
  t('High school', /\b(high ?school|teen(age|ager|agers|s)?)\b/g, 'high school', 'teenager'),
  t('College', /\b(college|university|fraternity)\b/g, 'college', 'university'),
  t('Coming of age', /\bcoming of age\b/g, 'coming of age'),
  t('Wedding', /\bweddings?\b/g, 'wedding'),
  t('Christmas', /\b(christmas|x ?mas|santa( claus)?)\b/g, 'christmas', 'santa claus'),
  t('Halloween', /\bhalloween\b/g, 'halloween'),
  t('Revenge', /\b(revenge|vengeance|avenge)\b/g, 'revenge'),
  t('Plot twist', /\b((plot )?twists?( endings?)?|mind ?(bending|blowing|fuck)|mindfuck)\b/g, 'plot twist', 'mind-bending'),
  t('Conspiracy', /\bconspirac(y|ies)\b/g, 'conspiracy'),
  t('Kidnapping', /\b(kidnapp?(ed|ing|ings)?|hostages?)\b/g, 'kidnapping', 'hostage'),
  t('Gambling', /\b(gambl(ing|ers?)|casinos?|poker)\b/g, 'gambling', 'casino', 'poker'),
  t('Politics', /\b(politic(s|al|ians?)|presidents?|white house)\b/g, 'politics', 'usa president', 'white house'),
  t('Royalty', /\b(royalty|royals?|kings?|queens?|princess(es)?)\b/g, 'royalty', 'queen', 'king', 'princess'),
  t('Cooking', /\b(cooking|chefs?|restaurants?)\b/g, 'cooking', 'chef', 'restaurant'),
  t('Dogs', /\bdogs?\b/g, 'dog'),
];

export interface Description {
  type?: 'Movie' | 'Series';
  /** first and last year, inclusive */
  years?: [number, number];
  genres: Genre[];
  themes: Theme[];
  minMinutes?: number;
  maxMinutes?: number;
  minRating?: number;
  unwatched?: boolean;
  sort?: 'new' | 'best';
  /** "with Tom Hanks": as typed */
  who?: string;
  /** "movies like Heat": as typed */
  like?: string;
  /** words left over that mean nothing special */
  words: string[];
  /** what was understood, to show back */
  labels: string[];
  /** something besides plain words was recognized */
  understood: boolean;
}

const FILLER = new Set(
  'a an and the of in on at to for from by about with that this these those is are was were be been i im ive me my we us our you your it its they their he she his her who whos whose what which where when some something anything any all one ones or but not no really very just please find show give want wanna watch watching looking see seen like set made based stuff good nice titles title have has havent hasnt featuring involving during released came out years year era time night tonight'.split(' '),
);
const NUMBER: Record<string, number> = { one: 1, two: 2, three: 3, an: 1, a: 1 };
const DECADES: Record<string, number> = { twenties: 1920, thirties: 1930, forties: 1940, fifties: 1950, sixties: 1960, seventies: 1970, eighties: 1980, nineties: 1990 };

/** Work out what a description asks for. */
export function describe(q: string, now = new Date().getFullYear()): Description {
  const d: Description = { genres: [], themes: [], words: [], labels: [], understood: false };
  // "1994-1999" and "90's" lose their punctuation here, which the patterns below expect
  let s = ` ${plain(q)} `;
  const take = (re: RegExp, fn: (...m: string[]) => boolean | void) => {
    let hit = false;
    s = s.replace(re, (...m) => {
      if (hit || fn(...(m as string[])) === false) return m[0];
      hit = true;
      return ' ';
    });
    return hit;
  };

  take(/\b(?:movies?|films?|shows?|series|something|anything|stuff) (?:just )?(?:like|similar to) (.+)$/, (_, x) => void (d.like = x.trim()));
  if (/\b(movies?|films?|flicks?)\b/.test(s) && !/\b(shows?|series)\b/.test(s)) d.type = 'Movie';
  else if (/\b(tv|shows|series|sitcoms?|docuseries)\b/.test(s) && !/\b(movies?|films?)\b/.test(s)) d.type = 'Series';
  if (d.like && /\b(movies?|films?) (just )?(like|similar)\b/.test(plain(q))) d.type = 'Movie';
  if (d.like && /\b(shows?|series) (just )?(like|similar)\b/.test(plain(q))) d.type = 'Series';

  d.unwatched = take(/\b(?:(?:that |which )?(?:i |ive |we |weve )?(?:havent|have not|never|not)(?: yet)? (?:seen|watched)(?: yet| before)?|unwatched|unseen)\b/, () => {}) || undefined;

  // how long
  const minutes = (n: string, half: string, unit: string, after: string) => (NUMBER[n] ?? Number(n)) * (/^h/.test(unit) ? 60 : 1) + (half || after ? 30 : 0);
  const amount = '(\\d+|an?|one|two|three)( and a half)? ?(hours?|hrs?|h|minutes?|mins?|m)( and a half)?\\b(?: long)?';
  take(new RegExp(`\\b(?:under|less than|shorter than|up to|at most|below|within) ${amount}`), (_, ...m) => void (d.maxMinutes = minutes(m[0], m[1], m[2], m[3])));
  take(new RegExp(`\\b(?:over|more than|longer than|at least|above) ${amount}`), (_, ...m) => void (d.minMinutes = minutes(m[0], m[1], m[2], m[3])));

  // when
  const century = (yy: number) => (yy < 30 ? 2000 : 1900) + yy;
  const real = (y: number) => y >= 1900 && y <= now + 1;
  const Y = '((?:19|20)\\d\\d)';
  const decade = (part: string | undefined, from: number) => {
    const [a, b] = part === 'early' ? [0, 3] : part === 'mid' ? [4, 6] : part === 'late' ? [6, 9] : [0, 9];
    d.years = [from + a, from + b];
  };
  const found =
    take(/\b(?:the )?(?:(early|mid|late) )?(19|20)?(\d)0 ?s\b/, (_, part, c, ten) => decade(part, c ? Number(`${c}${ten}0`) : century(Number(ten) * 10))) ||
    take(new RegExp(`\\b(?:(early|mid|late) )?(${Object.keys(DECADES).join('|')})\\b`), (_, part, w) => decade(part, DECADES[w])) ||
    take(new RegExp(`\\b(?:from |between )?${Y} (?:to |and |through |until )?${Y}\\b`), (_, a, b) => real(+a) && real(+b) && +a <= +b && void (d.years = [+a, +b])) ||
    take(new RegExp(`\\b(?:before|pre|older than) ${Y}\\b`), (_, a) => void (d.years = [1880, +a - 1])) ||
    take(new RegExp(`\\b(?:after|newer than) ${Y}\\b`), (_, a) => void (d.years = [+a + 1, now + 1])) ||
    take(new RegExp(`\\bsince ${Y}\\b`), (_, a) => void (d.years = [+a, now + 1])) ||
    take(new RegExp(`\\b(?:from |in )?${Y}\\b`), (_, a) => real(+a) && void (d.years = [+a, +a]));
  if (!found) {
    take(/\b(?:new(?:est)?|latest|recent(?:ly)?)\b/, () => ((d.years = [now - 2, now + 1]), void (d.sort = 'new')));
    if (!d.years) take(/\b(?:old(?:er)?|classics?|vintage)\b/, () => void (d.years = [1880, 1985]));
  }

  // how good, and how long without a number
  if (take(/\b(?:best|top(?: rated)?|high(?:ly|est) rated|greatest|acclaimed|award winning|must see)\b/, () => {})) (d.minRating = 7.3), (d.sort ??= 'best');
  else if (take(/\b(?:good|great|well rated)\b/, () => {})) d.minRating = 6.8;
  if (d.maxMinutes === undefined && take(/\b(?:short|quick)\b/, () => {})) d.maxMinutes = d.type === 'Series' ? 30 : 95;
  if (d.minMinutes === undefined && take(/\b(?:long|epic)\b/, () => {})) d.minMinutes = d.type === 'Series' ? 50 : 150;

  // who: before themes and genres, because names contain words too
  take(/\b(?:with|starring|featuring|directed by|by) ((?:(?!in |from |about |that |on |with )[\p{L}\p{N}]+ ?){2,4})/u, (_, x) => {
    const name = x
      .trim()
      .split(' ')
      .filter((w) => !/^(movies?|films?|shows?|series)$/.test(w))
      .join(' ');
    // "with a dog", "with time travel" are not names
    if (name.split(' ').length < 2 || FILLER.has(name.split(' ')[0]) || known(name)) return false;
    d.who = name;
  });

  for (const x of THEMES) if (s.match(x.re)) (d.themes.push(x), (s = s.replace(x.re, ' ')));
  const genres = GENRES.filter((x) => s.match(x.re));
  for (const x of genres) s = s.replace(x.re, ' ');
  d.genres = genres;

  d.words = [...new Set(s.replace(/\b(movies?|films?|flicks?|shows?|series|tv)\b/g, ' ').split(' ').filter((w) => w.length > 1 && !FILLER.has(w)))];
  const len = (m: number) => (m % 60 ? `${m} min` : `${m / 60} hour${m === 60 ? '' : 's'}`);
  const [from, to] = d.years ?? [];
  d.labels = [
    d.like && `Like ${title(d.like)}`,
    d.sort === 'new' ? 'New' : from && to ? (from === to ? `${from}` : to - from === 9 && from % 10 === 0 ? `${from}s` : from === 1880 ? `Before ${to + 1}` : to > now ? `Since ${from}` : `${from} to ${to}`) : '',
    ...d.genres.map((x) => x.label),
    ...d.themes.map((x) => x.label),
    d.who && `With ${title(d.who)}`,
    d.maxMinutes && `Under ${len(d.maxMinutes)}`,
    d.minMinutes && `Over ${len(d.minMinutes)}`,
    d.minRating && 'Highly rated',
    d.unwatched && 'Not watched yet',
  ].filter((x): x is string => !!x);
  d.understood = !!d.labels.length;
  if (d.type) d.labels.push(d.type === 'Movie' ? 'Movies' : 'Shows');
  return d;
}
const known = (text: string) => [...THEMES, ...GENRES].some((x) => text.search(x.re) >= 0);
const title = (s: string) => s.replace(/(^| )\p{L}/gu, (c) => c.toUpperCase());

const stem = (w: string) => (w.length > 4 ? w.replace(/(ies|ing|ed|es|s|y)$/, '') : w);
const texts = new WeakMap<Item, { tags: string; name: string; about: string; all: string[] }>();
function textOf(it: Item) {
  let x = texts.get(it);
  if (!x) {
    const tags = plain((it.Tags ?? []).join(' , '));
    const name = plain(it.Name);
    const about = plain(it.Overview ?? '');
    texts.set(it, (x = { tags, name, about, all: `${tags} ${name} ${about}`.split(' ') }));
  }
  return x;
}
const has = (text: string, re: RegExp) => text.search(re) >= 0;

/**
 * The titles that fit a description, best first. `cast` holds the ids of the titles with the person asked for.
 * Every filter has to fit; of the leftover words, at least half (rare words count for more).
 */
export function matchDescription(items: Item[], d: Description, cast?: Set<string>, now = new Date().getFullYear()): Item[] {
  if (d.who && !cast) return [];
  const left = items.filter((it) => {
    if (d.type && it.Type !== d.type) return false;
    if (cast && !cast.has(it.Id)) return false;
    if (d.unwatched && (it.UserData?.Played || it.UserData?.PlayedPercentage)) return false;
    if (d.years) {
      const y = it.ProductionYear;
      if (!y) return false;
      // a show counts for the years it ran, but for "new" only when it started
      const end = it.Type !== 'Series' || d.sort === 'new' ? y : it.Status === 'Continuing' ? now : it.EndDate ? new Date(it.EndDate).getFullYear() : y;
      if (y > d.years[1] || end < d.years[0]) return false;
    }
    const min = (it.RunTimeTicks ?? 0) / 600_000_000;
    if ((d.maxMinutes || d.minMinutes) && !min) return false;
    if (d.maxMinutes && min > d.maxMinutes + 0.5) return false;
    if (d.minMinutes && min < d.minMinutes) return false;
    if (d.minRating && (it.CommunityRating ?? 0) < d.minRating) return false;
    return d.genres.every((x) => it.Genres?.some((n) => x.names.includes(n)));
  });

  // how rare each leftover word is across the whole library
  const words = d.words.map(stem);
  const hits = (it: Item) => words.map((w) => textOf(it).all.some((h) => h.startsWith(w)));
  const seen = words.map(() => 0);
  if (words.length) for (const it of items) hits(it).forEach((h, i) => h && seen[i]++);
  const weight = seen.map((n) => Math.log((items.length + 1) / (n + 1)) + 0.1);
  const total = weight.reduce((a, b) => a + b, 0);

  const scored: { it: Item; score: number }[] = [];
  for (const it of left) {
    const x = textOf(it);
    let score = 0;
    let ok = true;
    for (const th of d.themes) {
      const n = (has(x.tags, th.re) ? 2 : 0) + (has(x.name, th.re) ? 1.5 : 0) + (has(x.about, th.re) ? 1 : 0);
      if (!n) ok = false;
      score += n;
    }
    if (ok && words.length) {
      const h = hits(it);
      const part = h.reduce((a, y, i) => a + (y ? weight[i] : 0), 0) / total;
      // one shared word out of a long sentence is a coincidence
      if (part < 0.5 || (words.length > 2 && h.filter(Boolean).length < 2)) ok = false;
      score += part * 3;
    }
    if (ok) scored.push({ it, score: score + (it.CommunityRating ?? 5) / 5 });
  }
  const by = d.sort === 'new' ? (i: Item) => Date.parse(i.PremiereDate ?? '') || Date.UTC(i.ProductionYear ?? 0, 0) : d.sort === 'best' ? (i: Item) => i.CommunityRating ?? 0 : null;
  return scored.sort((a, b) => (by ? by(b.it) - by(a.it) : b.score - a.score)).map((r) => r.it);
}

/** The same description as TMDB filters, for titles to request. Null when TMDB can't be asked for it. */
export function tmdbFilters(d: Description, type: 'Movie' | 'Series', keywords: number[][], today = new Date()): Record<string, string | number> | null {
  if (d.who || d.like || !d.understood || (d.type && d.type !== type)) return null;
  // every theme needs a keyword TMDB knows, otherwise the answer would be about something else
  if (keywords.some((k) => !k.length)) return null;
  const movie = type === 'Movie';
  const genres = d.genres.map((x) => (movie ? x.movie : x.tv));
  if (genres.some((x) => !x)) return null;
  const day = (y: number, end: boolean) => `${y}-${end ? '12-31' : '01-01'}`;
  const last = today.toISOString().slice(0, 10);
  const [gte, lte] = movie ? ['primaryReleaseDateGte', 'primaryReleaseDateLte'] : ['firstAirDateGte', 'firstAirDateLte'];
  const until = d.years && d.years[1] < today.getFullYear() ? day(d.years[1], true) : last;
  return {
    ...(genres.length ? { genre: [...new Set(genres)].join(',') } : {}),
    // TMDB takes "any of" or "all of", not both: with several themes, the main keyword of each
    ...(keywords.length ? { keywords: keywords.length === 1 ? keywords[0].join('|') : keywords.map((k) => k[0]).join(',') } : {}),
    ...(d.years ? { [gte]: day(d.years[0], false) } : {}),
    [lte]: until,
    ...(d.minMinutes ? { withRuntimeGte: d.minMinutes } : {}),
    ...(d.maxMinutes ? { withRuntimeLte: d.maxMinutes, ...(d.minMinutes ? {} : { withRuntimeGte: movie ? 45 : 5 }) } : {}),
    ...(d.minRating ? { voteAverageGte: d.minRating } : {}),
    voteCountGte: d.sort === 'best' ? 500 : d.sort === 'new' ? 20 : 50,
    sortBy: d.sort === 'best' ? 'vote_average.desc' : d.sort === 'new' ? (movie ? 'primary_release_date.desc' : 'first_air_date.desc') : 'vote_count.desc',
  };
}
