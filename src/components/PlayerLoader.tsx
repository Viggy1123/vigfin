import { backdropImage, logoImage, type Item } from '../api/jellyfin';
import { useTheme } from '../lib/theme';
import { Logo } from './Logo';

/**
 * Full-screen "starting playback" screen, styled per theme: dimmed backdrop, the title art,
 * and that theme's loading indicator. Pure transform/opacity animation.
 */
export function PlayerLoader({ item }: { item?: Item }) {
  const theme = useTheme();
  const art = item ? backdropImage(item, 1280) : undefined;
  const logo = item ? logoImage(item, 600) : undefined;
  const title = item?.Type === 'Episode' ? item.SeriesName : item?.Name;
  return (
    <div className={`ploader ploader--${theme}`}>
      {art && <img className="ploader__bg" src={art} alt="" decoding="async" />}
      <div className="ploader__shade" />
      <div className="ploader__center">
        <Logo className="ploader__logo" src={logo} alt={title}>{title && <div className="ploader__title">{title}</div>}</Logo>
        {item?.Type === 'Episode' && <div className="ploader__ep">{item.Name}</div>}
        <div className="ploader__spin" aria-label="Loading">
          {theme === 'apple' ? Array.from({ length: 12 }, (_, i) => <i key={i} style={{ transform: `rotate(${i * 30}deg)`, animationDelay: `${(i - 12) / 12}s` }} />) : null}
          {theme === 'prime' ? [0, 1, 2].map((i) => <i key={i} style={{ animationDelay: `${i * 0.16}s` }} />) : null}
        </div>
      </div>
    </div>
  );
}
