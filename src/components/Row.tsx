import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useDragScroll } from '../lib/dragScroll';
import { useRowMemory } from '../lib/scrollMemory';

/**
 * Horizontal row. Uses native overflow scrolling (compositor thread, buttery on every platform)
 * instead of JS-driven carousels. The section uses content-visibility so off-screen rows skip
 * layout and paint entirely.
 */
export function Row({ title, href, children, kind = 'poster', loading }: { title: string; href?: string; children: ReactNode; kind?: 'poster' | 'land' | 'rank'; loading?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  useDragScroll(track);
  useRowMemory(track, title, !loading);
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
      </header>
      <div className="row__track" ref={track}>
        {loading ? Array.from({ length: 8 }, (_, i) => <div key={i} className={`card card--${kind === "rank" ? "poster" : kind} card--skeleton`}><div className="card__art" /></div>) : children}
      </div>
    </section>
  );
}
