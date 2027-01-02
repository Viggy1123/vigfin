import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { channelLogo, chNum, live, programBackdrop, programImage, programSub, type Channel, type Program } from '../api/livetv';
import { ErrorState, Spinner } from '../components/Status';
import { IChevL, IChevR, IPlay } from '../components/Icons';
import { Img } from '../components/Img';

// Cable-style grid guide: channels run down the left, time runs across the top, a line marks "now".

const SLOT = 30 * 60_000;
const HOURS = 12;
type Filter = 'all' | 'fav' | 'movies' | 'tv';

const fmtTime = (d: Date | number) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fmtSlot = (d: number) => {
  const t = new Date(d);
  const h = t.getHours() % 12 || 12;
  const m = t.getMinutes();
  return m ? `${h}:${String(m).padStart(2, '0')}` : `${h}:00${t.getHours() < 12 ? 'a' : 'p'}`;
};
const ms = (s: string) => new Date(s).getTime();

function useNow(every = 30_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(t);
  }, [every]);
  return now;
}

function useLayout() {
  const get = () => (innerWidth < 700 ? { ppm: 4.2, chW: 96, rowH: 58 } : { ppm: 7, chW: 210, rowH: 66 });
  const [l, setL] = useState(get);
  useEffect(() => {
    const on = () => setL(get());
    addEventListener('resize', on);
    return () => removeEventListener('resize', on);
  }, []);
  return l;
}

export default function Guide() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const now = useNow();
  const { ppm, chW, rowH } = useLayout();
  // the window starts half an hour back so the program on now is fully visible
  const [winStart] = useState(() => Math.floor(Date.now() / SLOT) * SLOT - SLOT);
  const winEnd = winStart + HOURS * 3_600_000;
  const [filter, setFilter] = useState<Filter>(() => (localStorage.getItem('vigfin.guideFilter') as Filter) || 'all');
  const [sel, setSel] = useState<Program | null>(null);
  const grid = useRef<HTMLDivElement>(null);

  const channels = useQuery({ queryKey: ['live', 'channels'], queryFn: live.channels, refetchInterval: 5 * 60_000 });
  const ids = channels.data?.map((c) => c.Id) ?? [];
  const programs = useQuery({
    queryKey: ['live', 'programs', winStart, ids.join()],
    queryFn: () => live.programs(ids, new Date(winStart), new Date(winEnd)),
    enabled: ids.length > 0,
    refetchInterval: 10 * 60_000,
  });

  const byChannel = useMemo(() => {
    const m = new Map<string, Program[]>();
    for (const p of programs.data ?? []) {
      const a = m.get(p.ChannelId);
      if (a) a.push(p);
      else m.set(p.ChannelId, [p]);
    }
    return m;
  }, [programs.data]);

  const shown = useMemo(() => {
    const all = channels.data ?? [];
    if (filter === 'all') return all;
    if (filter === 'fav') return all.filter((c) => c.UserData?.IsFavorite);
    return all.filter((c) => {
      const ps = byChannel.get(c.Id) ?? [];
      const movies = ps.filter((p) => p.IsMovie).length;
      const isMovies = ps.length ? movies * 2 >= ps.length : !!c.CurrentProgram?.IsMovie;
      return filter === 'movies' ? isMovies : !isMovies;
    });
  }, [channels.data, byChannel, filter]);

  // pick the first channel's current show so the top panel is never empty
  const onNow = (c: Channel) => byChannel.get(c.Id)?.find((p) => ms(p.StartDate) <= now && ms(p.EndDate) > now);
  const selected = sel ?? (shown[0] && onNow(shown[0])) ?? null;

  // open scrolled to the current half hour
  const scrolled = useRef(false);
  useLayoutEffect(() => {
    const g = grid.current;
    if (!g || scrolled.current || !shown.length) return;
    scrolled.current = true;
    g.scrollLeft = (Math.floor(Date.now() / SLOT) * SLOT - winStart) / 60_000 * ppm;
  }, [shown.length, winStart, ppm]);

  const page = (dir: number) => grid.current?.scrollBy({ left: dir * 90 * ppm, behavior: 'smooth' });
  const toNow = () => grid.current?.scrollTo({ left: (Math.floor(Date.now() / SLOT) * SLOT - winStart) / 60_000 * ppm, behavior: 'smooth' });

  const setF = (f: Filter) => {
    setFilter(f);
    localStorage.setItem('vigfin.guideFilter', f);
  };
  const toggleFav = async (c: Channel) => {
    const on = !c.UserData?.IsFavorite;
    qc.setQueryData<Channel[]>(['live', 'channels'], (old) => old?.map((x) => (x.Id === c.Id ? { ...x, UserData: { ...x.UserData, IsFavorite: on } } : x)));
    await live.favorite(c.Id, on).catch(() => qc.invalidateQueries({ queryKey: ['live', 'channels'] }));
  };
  const watch = (channelId: string) => nav(`/live/${channelId}`);

  if (channels.isLoading) return <Spinner />;
  if (channels.error) return <ErrorState error={channels.error} retry={() => channels.refetch()} />;
  if (!channels.data?.length)
    return (
      <div className="page center-pad">
        <h1>Live TV</h1>
        <p className="empty">No channels yet. Once a tuner is added in Jellyfin, your channels show up here.</p>
      </div>
    );

  const slots: number[] = [];
  for (let t = winStart; t < winEnd; t += SLOT) slots.push(t);
  const trackW = HOURS * 60 * ppm;
  const nowX = (now - winStart) / 60_000 * ppm;
  const selCh = selected && channels.data.find((c) => c.Id === selected.ChannelId);
  const day = new Date(now).toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' });

  return (
    <div className="guide" style={{ '--g-ch': `${chW}px`, '--g-row': `${rowH}px` } as React.CSSProperties}>
      <Hero p={selected} ch={selCh ?? undefined} now={now} onWatch={watch} />

      <div className="guide__bar">
        <span className="guide__day">Today {day}</span>
        <div className="guide__chips" role="tablist">
          {(['all', 'fav', 'movies', 'tv'] as Filter[]).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={`chip ${filter === f ? 'chip--on' : ''}`} onClick={() => setF(f)}>
              {{ all: 'All Channels', fav: 'Favorites', movies: 'Movies', tv: 'TV Shows' }[f]}
            </button>
          ))}
        </div>
        <div className="guide__nav">
          <button className="chip" onClick={toNow}>Now</button>
          <button className="iconbtn" onClick={() => page(-1)} aria-label="Earlier"><IChevL /></button>
          <button className="iconbtn" onClick={() => page(1)} aria-label="Later"><IChevR /></button>
        </div>
      </div>

      <div className="guide__grid" ref={grid}>
        <div className="guide__inner" style={{ width: chW + trackW }}>
          <div className="guide__times">
            <div className="guide__corner" />
            <div className="guide__slots" style={{ width: trackW }}>
              {slots.map((t) => (
                <span key={t} style={{ left: (t - winStart) / 60_000 * ppm, width: 30 * ppm }} className={now >= t && now < t + SLOT ? 'is-now' : ''}>
                  {now >= t && now < t + SLOT ? `Now · ${fmtSlot(t)}` : fmtSlot(t)}
                </span>
              ))}
              <i className="guide__nowtick" style={{ transform: `translateX(${nowX}px)` }} />
            </div>
          </div>

          {shown.length === 0 && <p className="empty guide__empty">{filter === 'fav' ? 'Tap the star next to a channel to add it to Favorites.' : 'No channels match.'}</p>}
          {shown.map((c) => (
            <Row
              key={c.Id}
              c={c}
              ps={byChannel.get(c.Id) ?? []}
              winStart={winStart}
              winEnd={winEnd}
              ppm={ppm}
              now={now}
              selId={selected?.Id}
              onSel={setSel}
              onWatch={watch}
              onFav={toggleFav}
            />
          ))}
          <i className="guide__nowline" style={{ transform: `translateX(${chW + nowX}px)` }} />
        </div>
      </div>
    </div>
  );
}

const Row = memo(function Row(props: {
  c: Channel;
  ps: Program[];
  winStart: number;
  winEnd: number;
  ppm: number;
  now: number;
  selId?: string;
  onSel: (p: Program) => void;
  onWatch: (id: string) => void;
  onFav: (c: Channel) => void;
}) {
  const { c, ps, winStart, winEnd, ppm, now, selId, onSel, onWatch, onFav } = props;
  const logo = channelLogo(c);
  return (
    <div className="guide__row">
      <div className="guide__ch">
        <button className={`guide__star ${c.UserData?.IsFavorite ? 'is-on' : ''}`} onClick={() => onFav(c)} aria-label={c.UserData?.IsFavorite ? 'Remove from favorites' : 'Add to favorites'}>
          ★
        </button>
        <button className="guide__chbtn" onClick={() => onWatch(c.Id)} title={`Watch ${c.Name}`}>
          {logo ? <img src={logo} alt="" className="guide__logo" loading="lazy" /> : <span className="guide__chname">{c.Name}</span>}
          <span className="guide__num">{chNum(c)}</span>
        </button>
      </div>
      <div className="guide__track">
        {ps.length === 0 && <div className="guide__cell guide__cell--empty" style={{ left: 0, width: '100%' }}><span>{c.Name}</span></div>}
        {ps.map((p) => {
          const s = Math.max(ms(p.StartDate), winStart);
          const e = Math.min(ms(p.EndDate), winEnd);
          if (e <= s) return null;
          const on = ms(p.StartDate) <= now && ms(p.EndDate) > now;
          const past = ms(p.EndDate) <= now;
          const pct = on ? ((now - ms(p.StartDate)) / (ms(p.EndDate) - ms(p.StartDate))) * 100 : 0;
          return (
            <div
              key={p.Id}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && (selId === p.Id && on ? onWatch(c.Id) : onSel(p))}
              className={`guide__cell ${on ? 'is-on' : ''} ${past ? 'is-past' : ''} ${selId === p.Id ? 'is-sel' : ''}`}
              style={{ left: (s - winStart) / 60_000 * ppm, width: (e - s) / 60_000 * ppm }}
              onClick={() => (selId === p.Id && on ? onWatch(c.Id) : onSel(p))}
              onDoubleClick={() => on && onWatch(c.Id)}
              title={`${p.Name}\n${fmtTime(ms(p.StartDate))} – ${fmtTime(ms(p.EndDate))}`}
            >
              <span className="guide__txt">
                <b>{p.Name}</b>
                {programSub(p) && <small>{programSub(p)}</small>}
              </span>
              {on && <i className="guide__prog" style={{ transform: `scaleX(${pct / 100})` }} />}
            </div>
          );
        })}
      </div>
    </div>
  );
});

function Hero({ p, ch, now, onWatch }: { p: Program | null; ch?: Channel; now: number; onWatch: (id: string) => void }) {
  if (!p) return <section className="guide__hero guide__hero--empty" />;
  const s = ms(p.StartDate);
  const e = ms(p.EndDate);
  const on = s <= now && e > now;
  const left = Math.max(1, Math.round((e - now) / 60_000));
  const img = programImage(p, 640) ?? (ch && channelLogo(ch, 160));
  const sub = programSub(p);
  return (
    <section className="guide__hero">
      <div className={`guide__art ${programImage(p) ? '' : 'guide__art--logo'}`}>
        {programImage(p) && <Img src={programBackdrop(p)} className="fit__bg" eager />}
        {img ? <Img src={img} className="fit__art" eager /> : ch && <span className="guide__artname"><b>{chNum(ch)}</b>{ch.Name}</span>}
      </div>
      <div className="guide__info">
        <div className="guide__meta">
          {on ? <span className="guide__live">LIVE</span> : null}
          {ch && <span>{chNum(ch)} · {ch.Name}</span>}
          <span>{fmtTime(s)} – {fmtTime(e)}</span>
          {on && <span>{left} min left</span>}
        </div>
        <h1 className="guide__title">{p.Name}</h1>
        {sub && <p className="guide__sub">{sub}</p>}
        {on && (
          <div className="guide__bartrack">
            <i style={{ transform: `scaleX(${(now - s) / (e - s)})` }} />
          </div>
        )}
        {p.Overview && <p className="guide__ov">{p.Overview}</p>}
        <div className="guide__actions">
          {on ? (
            <button className="btn btn--play" onClick={() => onWatch(p.ChannelId)}>
              <IPlay /> Watch Live
            </button>
          ) : e <= now ? (
            <span className="guide__when">Already aired</span>
          ) : (
            <>
              <span className="guide__when">Starts at {fmtTime(s)}</span>
              <button className="btn" onClick={() => onWatch(p.ChannelId)}>Watch channel</button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
