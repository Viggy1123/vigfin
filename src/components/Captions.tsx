import { useEffect, useRef, type RefObject } from 'react';

type WebkitVideo = HTMLVideoElement & { webkitPresentationMode?: string };

const inPip = (v: WebkitVideo) => document.pictureInPictureElement === v || v.webkitPresentationMode === 'picture-in-picture';

/** Top of the picture? Jellyfin gives every line the same position, but leaves the SRT/ASS tag in the text. */
const atTop = (c: VTTCue) => /\{\\an[789]\}/.test(c.text) || (typeof c.line === 'number' && c.line >= 0 && c.line < (c.snapToLines ? 5 : 40));

function cueBox(c: VTTCue): HTMLElement | null {
  const box = document.createElement('div');
  box.className = 'caps__cue';
  box.appendChild(c.getCueAsHTML());
  // drop styling tags like {\an8} that players would otherwise show as text
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) walk.currentNode.nodeValue = walk.currentNode.nodeValue!.replace(/\{\\[^}]*\}/g, '');
  return box.textContent!.trim() ? box : null;
}

/**
 * Draws the chosen text subtitle track over the video. The browser's own captions (::cue) can't have
 * rounded corners or padding, so the track runs hidden and its lines are drawn here instead.
 * `rev` changes whenever the <track> elements were rebuilt.
 */
export function Captions({ video, index, rev }: { video: RefObject<HTMLVideoElement | null>; index: number; rev: unknown }) {
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const v = video.current as WebkitVideo | null;
    if (!v) return;
    const els = Array.from(v.querySelectorAll('track'));
    const el = els.find((t) => t.dataset.index === String(index));
    for (const t of els) if (t !== el) t.track.mode = 'disabled';
    const clear = () => {
      top.current!.textContent = '';
      bottom.current!.textContent = '';
    };
    clear();
    if (!el) return;
    const track = el.track;
    // the system's own player (iPhone full screen, Picture in Picture) can't show our captions, so it draws its own there
    let phoneFull = false;
    const native = () => phoneFull || inPip(v);
    const draw = () => {
      if (!top.current || !bottom.current) return;
      clear();
      if (native()) return;
      for (const c of Array.from(track.activeCues ?? []) as VTTCue[]) {
        const box = cueBox(c);
        if (box) (atTop(c) ? top : bottom).current!.appendChild(box);
      }
    };
    const setMode = (e?: Event) => {
      if (e?.type === 'webkitbeginfullscreen') phoneFull = true;
      if (e?.type === 'webkitendfullscreen') phoneFull = false;
      track.mode = native() ? 'showing' : 'hidden';
      draw();
    };
    setMode();
    const viewEvents = ['webkitbeginfullscreen', 'webkitendfullscreen', 'webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture'];
    viewEvents.forEach((e) => v.addEventListener(e, setMode));
    track.addEventListener('cuechange', draw);
    el.addEventListener('load', draw);
    v.addEventListener('seeked', draw);
    return () => {
      viewEvents.forEach((e) => v.removeEventListener(e, setMode));
      track.removeEventListener('cuechange', draw);
      el.removeEventListener('load', draw);
      v.removeEventListener('seeked', draw);
    };
  }, [video, index, rev]);

  return (
    <div className="caps">
      <div className="caps__at caps__at--top" ref={top} />
      <div className="caps__at caps__at--bottom" ref={bottom} />
    </div>
  );
}
