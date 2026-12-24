import { useState, type ReactNode } from 'react';

/** Title artwork. Shows `children` (usually the plain title) when a title has none or it doesn't load. */
export function Logo({ src, alt = '', className, lazy, children }: { src?: string; alt?: string; className: string; lazy?: boolean; children?: ReactNode }) {
  const [failed, setFailed] = useState<string>();
  if (!src || failed === src) return children;
  return <img className={className} src={src} alt={alt} loading={lazy ? 'lazy' : undefined} decoding="async" draggable={false} onError={() => setFailed(src)} />;
}
