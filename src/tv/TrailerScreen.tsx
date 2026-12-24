import { useEffect, useRef, useState } from 'react';
import { Video } from '../components/Trailer';
import { focusEl, useAutoFocus } from './focus';
import { useKeys } from './keys';

/** A trailer over the whole screen, with sound. Back closes it, and so does the end. */
export function TrailerScreen({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const from = useRef(document.activeElement as HTMLElement | null);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const id = ids[at];
  const next = () => setAt((n) => n + 1);
  useAutoFocus();
  useEffect(
    () => () => {
      const el = from.current;
      if (el && document.contains(el)) focusEl(el);
    },
    [],
  );
  // YouTube may be blocked or unreachable, and then says nothing at all
  useEffect(() => {
    if (!id) return;
    const t = window.setTimeout(() => !box.current?.querySelector('.trailer--on') && setAt(ids.length), 15_000);
    return () => window.clearTimeout(t);
  }, [id, ids.length]);
  useKeys((a) => {
    if (a !== 'back' && a !== 'stop') return false;
    onClose();
    return true;
  });
  return (
    <div className="ts" data-modal ref={box}>
      <p className="ts__note">{id ? 'Loading trailer' : "This trailer can't be played here."}</p>
      {id && <Video key={id} id={id} full failed={next} ended={onClose} />}
      <button className="ts__close" data-autofocus aria-label="Close trailer" onClick={onClose} />
    </div>
  );
}
