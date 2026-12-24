import { useEffect, useRef, useState } from 'react';

/** True once the element is (nearly) on screen, and from then on. For content that should only load when someone gets to it. */
export function useNear<T extends Element>(eager = false, margin = '600px') {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(eager);
  useEffect(() => {
    if (near || !ref.current) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: margin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near, margin]);
  return [ref, near] as const;
}
