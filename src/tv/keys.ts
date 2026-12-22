import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ensureFocus, move } from './focus';

// One place that turns every remote's key codes into the same few actions.

export type Action = 'left' | 'right' | 'up' | 'down' | 'ok' | 'back' | 'play' | 'pause' | 'playpause' | 'stop' | 'rewind' | 'forward' | 'chup' | 'chdown';

const CODES: Record<number, Action> = {
  37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok',
  8: 'back', 27: 'back', 166: 'back', 461: 'back', 10009: 'back', // Backspace, Esc, browser, LG, Samsung
  415: 'play', 19: 'pause', 179: 'playpause', 10252: 'playpause', 32: 'playpause', 413: 'stop', 178: 'stop',
  412: 'rewind', 227: 'rewind', 417: 'forward', 228: 'forward',
  33: 'chup', 427: 'chup', 34: 'chdown', 428: 'chdown',
};
const NAMES: Record<string, Action> = {
  GoBack: 'back', BrowserBack: 'back', MediaPlay: 'play', MediaPause: 'pause', MediaPlayPause: 'playpause', MediaStop: 'stop',
  MediaRewind: 'rewind', MediaFastForward: 'forward', ChannelUp: 'chup', ChannelDown: 'chdown',
};

/** Return true when the key was used; otherwise it goes to the next handler, then to focus movement. */
export type KeyHandler = (a: Action | null, e: KeyboardEvent) => boolean | void;
const stack: { current: KeyHandler }[] = [];

export function useKeys(fn: KeyHandler) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    stack.push(ref);
    return () => {
      stack.splice(stack.indexOf(ref), 1);
    };
  }, []);
}

/** Previous page of the app, or Home when this is the first one (going further back would leave the app). */
export function useBack() {
  const nav = useNavigate();
  return useCallback(() => (history.state?.idx > 0 ? nav(-1) : nav('/', { replace: true })), [nav]);
}

export function installKeys() {
  document.addEventListener('keydown', (e) => {
    const a = NAMES[e.key] ?? CODES[e.keyCode] ?? null;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].current(a, e)) {
        e.preventDefault();
        return;
      }
    }
    if (a === 'left' || a === 'right' || a === 'up' || a === 'down') {
      e.preventDefault();
      move(a);
    } else if (a === 'ok') {
      // holding OK must not press a button over and over
      if (e.repeat || ensureFocus()) e.preventDefault();
    } else if (a === 'back') e.preventDefault();
  });
}
