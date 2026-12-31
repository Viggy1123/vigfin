import { useSyncExternalStore } from 'react';
import { appConfig } from './config';
import { getParty } from './party';
import { showMessage } from './remote';

/**
 * AirPlay chosen before there is a movie (Safari only).
 *
 * Safari ties the chosen TV to one video element, and a page can't pick the TV by itself. So there is a single video
 * element for the whole visit: the button in the menu bar opens Apple's list for it, and the player then uses that same
 * element, which is already connected. In between it holds a still picture (public/airplay.mp4), because Safari on a Mac
 * only opens the list for a video that has loaded, and an iPhone only connects one that plays.
 */
export type AirVideo = HTMLVideoElement & {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
};

/** Apple gives no other browser a way to start AirPlay. */
export const hasAirPlay = 'webkitShowPlaybackTargetPicker' in HTMLVideoElement.prototype;

let el: AirVideo | null = null;
let onTv = false;
let inPlayer = false;
/** The still picture is loaded, not a movie. */
let standing = false;
let offTimer = 0;
let restTimer = 0;
const subs = new Set<() => void>();

export const isOnTv = () => onTv;
export function setOnTv(on: boolean) {
  window.clearTimeout(offTimer);
  if (on === onTv) return;
  onTv = on;
  subs.forEach((f) => f());
}
export const useOnTv = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => onTv,
  );

export function newVideo(): AirVideo {
  const v = document.createElement('video') as AirVideo;
  v.playsInline = true;
  v.preload = 'auto';
  v.crossOrigin = 'anonymous';
  return v;
}

/** Changing what plays makes Safari report "TV off" and then "on" again, so only believe an "off" that lasts. */
function offUnlessBack(ms: number) {
  window.clearTimeout(offTimer);
  offTimer = window.setTimeout(() => {
    if (!inPlayer && !el?.webkitCurrentPlaybackTargetIsWireless) setOnTv(false);
  }, ms);
}

/** Playing keeps the TV connected, but nobody needs that all night. */
function playStill(ms: number) {
  if (!el || !standing) return;
  el.play().catch(() => {});
  window.clearTimeout(restTimer);
  restTimer = window.setTimeout(() => standing && !inPlayer && el?.pause(), ms);
}

function video(): AirVideo {
  if (el) return el;
  const v = (el = newVideo());
  v.setAttribute('x-webkit-airplay', 'allow');
  // Safari only looks for TVs while something listens for them
  v.addEventListener('webkitplaybacktargetavailabilitychanged', () => {});
  v.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => {
    if (inPlayer) return; // the player handles it
    if (!v.webkitCurrentPlaybackTargetIsWireless) return offUnlessBack(8000);
    const fresh = !onTv;
    setOnTv(true);
    playStill(10 * 60_000);
    if (fresh) showMessage('TV connected', 'Press play on anything and it goes to the TV.', 5000);
  });
  return v;
}

/** The TV fetches the picture itself, so it needs an address that it can reach. */
let still: Promise<string> | null = null;
function stillUrl() {
  const own = `${location.origin}/airplay.mp4`;
  still ??= appConfig().then(async ({ lanOrigin }) => {
    const lan = `${lanOrigin}/airplay.mp4`;
    if (lan === own || (location.protocol === 'https:' && lan.startsWith('http:'))) return own;
    const ok = await fetch(lan, { method: 'HEAD', signal: AbortSignal.timeout(2500) }).then((r) => r.ok, () => false);
    return ok ? lan : own;
  });
  return still;
}

/** Puts the video where nobody sees it, with the still picture in it. */
export async function prepareAirPlay() {
  const v = video();
  if (inPlayer) return;
  if (!v.isConnected) {
    v.className = 'airvideo';
    v.ariaHidden = 'true';
    v.tabIndex = -1;
    document.body.append(v);
  }
  if (standing) return;
  const url = await stillUrl();
  if (inPlayer || standing) return;
  standing = true;
  v.loop = true;
  v.src = url;
  if (onTv) {
    playStill(10 * 60_000);
    offUnlessBack(15_000);
  }
}

/** Opens Apple's list of TVs. Call it straight from a click. */
export function pickAirPlay() {
  const v = video();
  void prepareAirPlay();
  v.webkitShowPlaybackTargetPicker?.();
  // a minute is plenty to choose; without a TV it only plays out of sight
  if (navigator.maxTouchPoints > 1 || onTv) playStill(onTv ? 10 * 60_000 : 60_000);
}

/** For the player. With a TV connected the still picture stays in until the movie replaces it, so the TV isn't let go. */
export function takeAirVideo() {
  const v = video();
  inPlayer = true;
  window.clearTimeout(offTimer);
  window.clearTimeout(restTimer);
  v.removeAttribute('aria-hidden');
  v.removeAttribute('tabindex');
  v.pause();
  // a watch party would take the still picture for the movie being ready
  if (!onTv || getParty().status !== 'off') {
    endStill(v);
    v.removeAttribute('src');
    v.load();
  }
  return v;
}
export const isStill = (v: HTMLVideoElement) => v === el && standing;
/** Call right before a movie goes in. */
export function endStill(v: HTMLVideoElement) {
  if (v !== el) return;
  standing = false;
  v.loop = false;
}
/** The player is done with it, and has taken its movie out. */
export function parkAirVideo(v: HTMLVideoElement) {
  if (v !== el) return;
  inPlayer = false;
  v.querySelectorAll('track').forEach((t) => t.remove());
  v.removeAttribute('poster');
  v.removeAttribute('style');
  v.playbackRate = 1;
  void prepareAirPlay();
}
