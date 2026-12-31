import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { channelLogo, chNum, live, programBackdrop, programImage, programSub, type Channel, type Program } from '../../api/livetv';
import { useAutoFocus } from '../focus';
import { clock, Pic, Spinner } from '../ui';

const HALF = 30 * 60_000;
const SPAN = 3 * 60 * 60_000; // hours shown across
const ms = (s: string) => new Date(s).getTime();

export default function Guide() {
  const nav = useNavigate();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const start = Math.floor(now / HALF) * HALF;
  const end = start + SPAN;
  const ch = useQuery({ queryKey: ['live', 'channels'], queryFn: live.channels, staleTime: 5 * 60_000 });
  const ids = ch.data?.map((c) => c.Id) ?? [];
  const progs = useQuery({
    queryKey: ['live', 'programs', 'tv', start, ids.join()],
    queryFn: () => live.programs(ids, new Date(start), new Date(end)),
    enabled: !!ids.length,
    placeholderData: (p) => p,
  });
  const by = useMemo(() => {
    const m: Record<string, Program[]> = {};
    for (const p of progs.data ?? []) (m[p.ChannelId] ??= []).push(p);
    return m;
  }, [progs.data]);
  const [sel, setSel] = useState<{ c: Channel; p?: Program } | null>(null);
  useAutoFocus(!!ch.data && !progs.isLoading);
  if (ch.isLoading || progs.isLoading) return <Spinner />;
  if (!ch.data?.length) return <p className="note">No channels yet. Channels added in Jellyfin show up here.</p>;
  const pct = (t: number) => ((Math.min(Math.max(t, start), end) - start) / SPAN) * 100;
  const p = sel?.p;
  return (
    <div className="page guide">
      <div className="guide__info">
        <span className="guide__pic">
          {p && <Pic src={programBackdrop(p)} className="fit__bg" />}
          {p && <Pic src={programImage(p, 480)} className="fit__art" />}
        </span>
        <div>
          <p className="meta">
            {sel && `${chNum(sel.c)} · ${sel.c.Name}`}
            {p && `  ·  ${clock(ms(p.StartDate))} to ${clock(ms(p.EndDate))}`}
          </p>
          <h1>{p?.Name ?? sel?.c.Name}</h1>
          {p && <h3>{programSub(p)}</h3>}
          <p className="over">{p?.Overview}</p>
        </div>
      </div>
      <div className="guide__times">
        {Array.from({ length: SPAN / HALF }, (_, i) => (
          <span key={i}>{clock(start + i * HALF)}</span>
        ))}
      </div>
      <div className="view view--guide">
        <i className="guide__now" style={{ transform: `translateX(${(pct(now) / 100) * 72}rem)` }} />
        <div data-scroll="center" className="scroller">
          {ch.data.map((c) => {
            const list = (by[c.Id] ?? []).filter((x) => ms(x.EndDate) > now && ms(x.StartDate) < end);
            const logo = channelLogo(c);
            return (
              <div className="guide__row" data-row key={c.Id}>
                <span className="guide__ch">
                  <b>{chNum(c)}</b>
                  {logo ? <img src={logo} alt={c.Name} /> : <em>{c.Name}</em>}
                </span>
                <span className="guide__cells">
                  {!list.length && (
                    <button className="cell" style={{ left: 0, width: '100%' }} data-fid={`g:${c.Id}`} onFocus={() => setSel({ c })} onClick={() => nav(`/live/${c.Id}`)}>
                      <b>{c.Name}</b>
                    </button>
                  )}
                  {list.map((x) => {
                    const l = pct(ms(x.StartDate));
                    const on = ms(x.StartDate) <= now;
                    return (
                      <button
                        key={x.Id}
                        className={`cell ${on ? 'cell--on' : ''}`}
                        style={{ left: `${l}%`, width: `${pct(ms(x.EndDate)) - l}%` }}
                        data-fid={on ? `g:${c.Id}` : undefined}
                        onFocus={() => setSel({ c, p: x })}
                        onClick={() => nav(`/live/${c.Id}`)}
                      >
                        <b>{x.Name}</b>
                        <small>{programSub(x)}</small>
                      </button>
                    );
                  })}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
