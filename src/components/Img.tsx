import { memo, useState } from 'react';

/** Lazy, async-decoded image that fades in with opacity only (GPU composited, no layout work). */
export const Img = memo(function Img({ src, alt = '', className = '', eager = false, name }: { src?: string; alt?: string; className?: string; eager?: boolean; /** written on the empty box when there is no picture */ name?: string }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState<string>(); // the address that failed: the next picture gets its own chance
  if (!src || failed === src) return <div className={`img img--empty ${className}`} aria-hidden>{name && <span>{name}</span>}</div>;
  return (
    <img
      className={`img ${loaded ? 'img--in' : ''} ${className}`}
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(src)}
    />
  );
});
