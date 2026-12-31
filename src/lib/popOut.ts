import { useSyncExternalStore } from 'react';
import { getParty } from './party';
import { getVoice, subscribeVoice } from './voice';

// Someone's camera in a window of its own. It lives outside React, so it stays when the player or the page changes.

interface Out {
  close(): void;
  show(s: MediaStream): void;
}
interface DocPip extends EventTarget {
  window: Window | null;
  requestWindow(o: { width: number; height: number }): Promise<Window>;
}
const docPip = () => (window as unknown as { documentPictureInPicture?: DocPip }).documentPictureInPicture;
const touch = () => matchMedia('(pointer: coarse)').matches;

const outs = new Map<string, Out>();
let ids: string[] = [];
const subs = new Set<() => void>();
function changed() {
  ids = [...outs.keys()];
  subs.forEach((f) => f());
}
/** Member ids of those who have their own window now. */
export const usePopped = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => ids,
  );

/** Phones have no windows, only the system's floating video. */
export const canPopOut = () => !!docPip() || !!document.pictureInPictureEnabled || !touch();

function fill(id: string, w: Window, name: string, stream: MediaStream) {
  const d = w.document;
  d.title = name;
  d.body.style.cssText = 'margin:0;background:#000;overflow:hidden;font:600 14px system-ui,sans-serif;color:#fff';
  const v = d.createElement('video');
  v.autoplay = v.muted = v.playsInline = true; // the sound comes from the voice chat
  v.style.cssText = `position:fixed;left:0;top:0;width:100%;height:100%;object-fit:cover;${id === getParty().me ? 'transform:scaleX(-1)' : ''}`;
  v.srcObject = stream;
  const who = d.createElement('span');
  who.textContent = name;
  who.style.cssText = 'position:fixed;left:10px;bottom:10px;padding:4px 10px;border-radius:99px;background:#000a';
  d.body.append(v, who);
  v.play().catch(() => {});
  const gone = () => outs.get(id) === out && (outs.delete(id), changed());
  const out: Out = {
    close: () => w.close(),
    show: (s) => {
      if (v.srcObject === s) return;
      v.srcObject = s;
      v.play().catch(() => {});
    },
  };
  w.addEventListener('pagehide', gone);
  outs.set(id, out);
  changed();
}

/** Call this from a tap. `tile` is the video on the page. False: the browser didn't allow it. */
export async function popOut(id: string, name: string, tile: HTMLVideoElement | null) {
  const stream = getVoice().pictures[id];
  if (!stream) return false;
  const pip = docPip();
  // stays on top of everything, but there can be only one
  if (pip && !pip.window) {
    try {
      fill(id, await pip.requestWindow({ width: 360, height: 220 }), name, stream);
      return true;
    } catch {
      /* the next way */
    }
  }
  if (!pip && tile && document.pictureInPictureEnabled && !document.pictureInPictureElement) {
    try {
      await tile.requestPictureInPicture();
      const out: Out = { close: () => void document.exitPictureInPicture().catch(() => {}), show: () => {} };
      outs.set(id, out);
      tile.addEventListener('leavepictureinpicture', () => outs.get(id) === out && (outs.delete(id), changed()), { once: true });
      changed();
      return true;
    } catch {
      /* the next way */
    }
  }
  if (touch()) return false;
  const w = window.open('', '', 'popup,width=400,height=260');
  if (!w) return false;
  fill(id, w, name, stream);
  return true;
}
export function popIn(id: string) {
  const o = outs.get(id);
  outs.delete(id);
  o?.close();
  changed();
}

// the camera went off, or the connection was made again
subscribeVoice(() => {
  const { pictures, status } = getVoice();
  for (const [id, o] of [...outs]) {
    if (pictures[id]) o.show(pictures[id]);
    // a short break in the connection shouldn't close it
    else if (status !== 'on' || !getParty().members.find((m) => m.id === id)?.voice?.cam) popIn(id);
  }
});
if (typeof window !== 'undefined') addEventListener('pagehide', () => outs.forEach((o) => o.close()));
