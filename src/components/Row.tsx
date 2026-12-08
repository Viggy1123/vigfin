import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IChevL, IChevR } from './Icons';

/**
 * Horizontal row. Uses native overflow scrolling (compositor thread, buttery on every platform)
 * instead of JS-driven carousels. The section uses content-visibility so off-screen rows skip
 * layout and paint entirely.
 */
export function Row({ title, href, children, kind = 'poster', loading }: { title: string; href?: string; children: ReactNode; kind?: 'poster' | 'land' | 'rank'; loading?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const scroll = (dir: 1 | -1) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  return (
    <section className={`row row--${kind}`}>
      <header className="row__head">
        <h2>
          {href ? (
            <Link to={href}>
              {title} <span className="row__explore">Explore All</span>
              <span className="row__more">›</span>
            </Link>
          ) : (
            title
          )}
        </h2>
        {href && (
          <Link to={href} className="row__seemore">
            See more
          </Link>
        )}
        <div className="row__arrows">
          <button className="iconbtn iconbtn--sm" onClick={() => scroll(-1)} aria-label="Scroll left" tabIndex={-1}>
            <IChevL />
          </button>
          <button className="iconbtn iconbtn--sm" onClick={() => scroll(1)} aria-label="Scroll right" tabIndex={-1}>
            <IChevR />
          </button>
        </div>
      </header>
      <div className="row__track" ref={track}>
        {loading ? Array.from({ length: 8 }, (_, i) => <div key={i} className={`card card--${kind === "rank" ? "poster" : kind} card--skeleton`}><div className="card__art" /></div>) : children}
      </div>
    </section>
  );
}
