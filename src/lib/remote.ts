import { useEffect, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { deviceId, jf, JF, session } from '../api/jellyfin';

/**
 * Lets Jellyfin's dashboard (and other Jellyfin apps) control this browser, like the official web
 * client: play/pause/stop/seek, next/previous, volume, mute, audio/subtitle tracks, "Play on" a
 * device, and "Send message". We tell the server what we support, then keep a WebSocket open and
 * act on the commands it pushes.
 */
export type RemoteCommand =
  | { type: 'playstate'; command: string; seekTicks?: number }
  | { type: 'general'; name: string; args: Record<string, string> };

type PlayerHandler = (c: RemoteCommand) => void;
let playerHandler: PlayerHandler | null = null;
/** The player registers itself while it is open. */
export function setRemotePlayer(h: PlayerHandler | null) {
  playerHandler = h;
}

// ---- on-screen messages ("Send message" from the dashboard) ----
export interface RemoteMessage {
  id: number;
  header?: string;
  text: string;
}
let message: RemoteMessage | null = null;
const msgSubs = new Set<() => void>();
let msgTimer = 0;
export function showMessage(header: string | undefined, text: string, ms: number) {
  message = { id: Date.now(), header, text };
  msgSubs.forEach((f) => f());
  window.clearTimeout(msgTimer);
  msgTimer = window.setTimeout(() => {
    message = null;
    msgSubs.forEach((f) => f());
  }, ms);
}
export function dismissMessage() {
  message = null;
  msgSubs.forEach((f) => f());
}
export function useRemoteMessage() {
  return useSyncExternalStore(
    (f) => {
      msgSubs.add(f);
      return () => msgSubs.delete(f);
    },
    () => message,
  );
}

const SUPPORTED = [
  'DisplayMessage', 'SendString', 'SetVolume', 'VolumeUp', 'VolumeDown', 'Mute', 'Unmute', 'ToggleMute',
  'SetAudioStreamIndex', 'SetSubtitleStreamIndex', 'ToggleFullscreen', 'GoHome', 'GoToSearch', 'Back', 'PlayMediaSource', 'PlayNext',
];

async function reportCapabilities() {
  await jf('/Sessions/Capabilities/Full', {
    method: 'POST',
    body: { PlayableMediaTypes: ['Video'], SupportedCommands: SUPPORTED, SupportsMediaControl: true, SupportsPersistentIdentifier: false },
  });
}

/** Mount once while signed in. Keeps the socket alive and reconnects with backoff. */
export function useRemoteControl(signedIn: boolean) {
  const nav = useNavigate();
  useEffect(() => {
    if (!signedIn) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let retry = 0;
    let keepAlive = 0;
    let reconnect = 0;

    const handle = (msg: { MessageType: string; Data?: any }) => {
      const d = msg.Data ?? {};
      switch (msg.MessageType) {
        case 'ForceKeepAlive': {
          const secs = Number(d) || 60;
          window.clearInterval(keepAlive);
          keepAlive = window.setInterval(() => ws?.readyState === 1 && ws.send(JSON.stringify({ MessageType: 'KeepAlive' })), (secs * 1000) / 2);
          break;
        }
        case 'Playstate':
          playerHandler?.({ type: 'playstate', command: d.Command, seekTicks: d.SeekPositionTicks });
          break;
        case 'Play': {
          // "Play on this device" from another Jellyfin app
          const id = d.ItemIds?.[0];
          if (id) nav(`/play/${id}${d.StartPositionTicks ? `?t=${d.StartPositionTicks}` : ''}`, { state: { here: true } }); // not on to the TV chosen here
          break;
        }
        case 'GeneralCommand': {
          const name: string = d.Name;
          const args: Record<string, string> = d.Arguments ?? {};
          if (name === 'DisplayMessage' || name === 'SendString') {
            showMessage(args.Header, args.Text ?? args.String ?? '', Number(args.TimeoutMs) || 8000);
          } else if (name === 'GoHome') nav('/');
          else if (name === 'GoToSearch') nav('/search');
          else if (name === 'Back') history.back();
          else playerHandler?.({ type: 'general', name, args });
          break;
        }
      }
    };

    const connect = () => {
      if (closed) return;
      let token = '';
      try {
        token = session().token;
      } catch {
        return;
      }
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}${JF}/socket?ApiKey=${encodeURIComponent(token)}&deviceId=${encodeURIComponent(deviceId())}`);
      ws.onopen = () => {
        retry = 0;
        reportCapabilities().catch(() => {});
      };
      ws.onmessage = (e) => {
        try {
          handle(JSON.parse(e.data));
        } catch {
          /* ignore malformed */
        }
      };
      ws.onclose = () => {
        window.clearInterval(keepAlive);
        if (closed) return;
        reconnect = window.setTimeout(connect, Math.min(30_000, 1000 * 2 ** retry++));
      };
    };
    // capabilities over HTTP too, so the dashboard shows controls even before the socket is up
    reportCapabilities().catch(() => {});
    connect();
    return () => {
      closed = true;
      window.clearInterval(keepAlive);
      window.clearTimeout(reconnect);
      ws?.close();
    };
  }, [signedIn, nav]);
}
