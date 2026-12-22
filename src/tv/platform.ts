// What differs between TV platforms: leaving the app, extra remote keys, and keeping the screen on.

interface TvWindow {
  tizen?: {
    application?: { getCurrentApplication(): { exit(): void } };
    tvinputdevice?: { registerKey(k: string): void };
  };
  webOSSystem?: { platformBack?(): void };
  PalmSystem?: { platformBack?(): void };
  /** Added by the Android TV / Fire TV app (see tv/android). */
  VigfinAndroid?: { exit(): void; keepScreenOn(on: boolean): void; changeServer(): void };
}
const w = window as unknown as TvWindow;
const ua = navigator.userAgent;

export type Platform = 'tizen' | 'webos' | 'android' | 'vizio' | 'browser';
export const platform: Platform = w.VigfinAndroid
  ? 'android'
  : /Tizen/i.test(ua)
    ? 'tizen'
    : /Web0S|webOS/i.test(ua)
      ? 'webos'
      : /VIZIO|SmartCast/i.test(ua)
        ? 'vizio'
        : 'browser';

/** TV web engines whose own video player handles HLS better than a JavaScript one. */
export const nativeHls = platform === 'tizen' || platform === 'webos';

const TIZEN_KEYS = ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', 'ChannelUp', 'ChannelDown'];

export function rememberPlatform() {
  document.documentElement.dataset.platform = platform;
  for (const k of TIZEN_KEYS) {
    try {
      w.tizen?.tvinputdevice?.registerKey(k);
    } catch {
      /* not on this remote */
    }
  }
}

export function exitApp() {
  try {
    if (w.VigfinAndroid) return w.VigfinAndroid.exit();
    if (w.tizen?.application) return w.tizen.application.getCurrentApplication().exit();
    const lg = w.webOSSystem ?? w.PalmSystem;
    if (lg?.platformBack) return lg.platformBack();
  } catch {
    /* fall through */
  }
  window.close();
}

export function keepScreenOn(on: boolean) {
  w.VigfinAndroid?.keepScreenOn(on);
}

/** Only the Android app can reopen its server screen; the Samsung and LG launchers ask again when the server is unreachable. */
export const changeServer = w.VigfinAndroid ? () => w.VigfinAndroid!.changeServer() : undefined;
