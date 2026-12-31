import { useEffect, useRef, useState, type RefObject } from 'react';
import { shiftAt } from '../lib/movieClock';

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

const SLOW = 'Getting subtitles ready. The first time can take a few minutes.';
const FAILED = "The server couldn't load these subtitles. Try another track.";
const EMPTY = 'This subtitle track is empty.';

/**
 * Fetches a subtitle file, and keeps trying while the server is still preparing it.
 * Jellyfin reads the whole video to pull out its subtitles the first time, which takes minutes on a big file.
 * Proxies give up on that request (Cloudflare after about 100 s) while Jellyfin carries on, so a later try gets the
 * finished file. A <track> loading by itself would give up at the first failure and stay blank.
 */
async function fetchSubs(url: string, signal: AbortSignal): Promise<string> {
  const giveUp = Date.now() + 20 * 60_000;
  let serverErrors = 0;
  for (let wait = 3000; ; wait = Math.min(wait * 2, 20_000)) {
    let status = 0; // 0 = connection dropped
    try {
      const r = await fetch(url, { signal });
      if (r.ok) return await r.text();
      status = r.status;
    } catch {
      /* retried below */
    }
    if (signal.aborted) throw new Error('aborted');
    // Jellyfin itself said no: every retry of a 500 makes it read the whole video again, so only a few
    if (status === 500) serverErrors++;
    if ((status >= 400 && status < 500 && status !== 408 && status !== 429) || serverErrors >= 3 || Date.now() > giveUp) throw new Error(`subtitles: ${status}`);
    await new Promise((ok) => setTimeout(ok, wait));
    if (signal.aborted) throw new Error('aborted');
  }
}

/**
 * Draws the chosen text subtitle track over the video. The browser's own captions (::cue) can't have
 * rounded corners or padding, so the track runs hidden and its lines are drawn here instead.
 * `rev` changes whenever the <track> elements were rebuilt. `quiet` leaves out the loading and error notes, for
 * when the viewer has subtitles off and only the foreign-dialogue lines would show.
 */
export function Captions({ video, index, rev, quiet }: { video: RefObject<HTMLVideoElement | null>; index: number; rev: unknown; quiet: boolean }) {
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState('');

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
    setNote('');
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
    // a converted stream's clock can be seconds away from its picture, and the lines go by the clock
    let moved = 0;
    const align = () => {
      const by = shiftAt(v);
      if (Math.abs(by - moved) < 0.05 || !track.cues?.length) return;
      for (const c of Array.from(track.cues)) {
        c.startTime += moved - by;
        c.endTime += moved - by;
      }
      moved = by;
      draw();
    };
    const onLoad = () => {
      moved = 0;
      align();
      draw();
    };
    const setMode = (e?: Event) => {
      if (e?.type === 'webkitbeginfullscreen') phoneFull = true;
      if (e?.type === 'webkitendfullscreen') phoneFull = false;
      track.mode = native() ? 'showing' : 'hidden';
      draw();
    };
    setMode();
    const stop = new AbortController();
    let noteTimer = 0;
    const say = (text: string, forMs?: number) => {
      window.clearTimeout(noteTimer);
      setNote(text);
      if (forMs) noteTimer = window.setTimeout(() => setNote(''), forMs);
    };
    if (!el.src) {
      noteTimer = window.setTimeout(() => setNote(SLOW), 2500);
      fetchSubs(el.dataset.src!, stop.signal).then(
        (text) => {
          if (stop.signal.aborted) return;
          if (text.includes('-->')) say('');
          else say(EMPTY, 8000);
          const blob = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
          el.addEventListener('load', () => URL.revokeObjectURL(blob), { once: true });
          el.src = blob;
        },
        () => !stop.signal.aborted && say(FAILED, 12_000),
      );
    }
    const viewEvents = ['webkitbeginfullscreen', 'webkitendfullscreen', 'webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture'];
    viewEvents.forEach((e) => v.addEventListener(e, setMode));
    track.addEventListener('cuechange', draw);
    el.addEventListener('load', onLoad);
    v.addEventListener('timeupdate', align);
    v.addEventListener('seeked', draw);
    return () => {
      stop.abort();
      window.clearTimeout(noteTimer);
      viewEvents.forEach((e) => v.removeEventListener(e, setMode));
      track.removeEventListener('cuechange', draw);
      el.removeEventListener('load', onLoad);
      v.removeEventListener('timeupdate', align);
      for (const c of moved ? Array.from(track.cues ?? []) : []) [c.startTime, c.endTime] = [c.startTime + moved, c.endTime + moved]; // chosen again later: as it was
      v.removeEventListener('seeked', draw);
    };
  }, [video, index, rev]);

  return (
    <div className="caps">
      <div className="caps__at caps__at--top" ref={top} />
      <div className="caps__at caps__at--bottom" ref={bottom} />
      {note && !quiet && (
        <div className="caps__at caps__at--bottom">
          <div className="caps__cue caps__note">{note}</div>
        </div>
      )}
    </div>
  );
}
