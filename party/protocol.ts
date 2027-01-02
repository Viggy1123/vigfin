// What the watch party service and the apps say to each other. Shared by both sides.

export const PROTOCOL = 1;
/** The ones everybody starts with. People can pick others in the web player (see emoji.ts). */
export const REACTIONS = ['😂', '❤️', '😱', '👏', '😢', '🔥', '🍿', '👎'];
export const CHAT_MAX = 500;
export const QUEUE_MAX = 50;
/** Everyone in voice chat talks to everyone else directly, so there is a limit to how many that can be. */
export const VOICE_MAX = 8;

/**
 * - paused: stopped at `pos`.
 * - waiting: about to play from `pos`, as soon as everyone in `waitingFor` has the video loaded there.
 * - playing: at `pos` at server time `at` (which can be a moment in the future, so everyone starts together).
 */
export type Phase = 'paused' | 'waiting' | 'playing';
export interface PartyState {
  /** Empty while the party hasn't picked anything yet. */
  item: string;
  phase: Phase;
  pos: number;
  at: number;
  rate: number;
  /** Goes up whenever the position jumps. A member's "ready" only counts for the epoch it names. */
  epoch: number;
  /** Members whose video is still loading. */
  waitingFor: string[];
  /** False until the first play, while people are still arriving. */
  started: boolean;
}

/** Where the video should be at server time `now`, in seconds. */
export const positionAt = (s: PartyState, now: number) => (s.phase === 'playing' ? s.pos + (Math.max(0, now - s.at) / 1000) * s.rate : s.pos);

/**
 * - loading: opening the video or catching up. Never holds up the group while it plays.
 * - buffering: ran out of video while playing in time with the others.
 * - away: the phone is locked or the app is in the background with the video stopped.
 * - blocked: can't play until the person does something.
 */
export type Status = 'ready' | 'loading' | 'buffering' | 'away' | 'blocked';
export type Device = 'computer' | 'phone' | 'tv';
export interface Member {
  id: string;
  user: string;
  name: string;
  device: Device;
  /** False for someone who only chats, for example on a phone next to the TV. */
  watching: boolean;
  online: boolean;
  status: Status;
  /** In the voice chat. `sid` is new each time someone joins it, so the others know to connect again. */
  voice?: { sid: string; muted: boolean; /** The camera is on. */ cam?: boolean };
}

/** Something to watch after this. */
export interface QueueEntry {
  id: string;
  item: string;
  /** Who added it. */
  user: string;
  name: string;
}

export type EventKind = 'created' | 'join' | 'leave' | 'lost' | 'kick' | 'host' | 'play' | 'pause' | 'seek' | 'rate' | 'item' | 'hold' | 'without' | 'slow' | 'end' | 'settings' | 'queue' | 'voice' | 'auto';
export interface LogEntry {
  id: number;
  at: number;
  user: string;
  name: string;
  /** A chat message... */
  text?: string;
  /** ...or something that happened. */
  ev?: EventKind;
  /** Position, speed or number of titles, for events that have one. */
  n?: number;
}
export interface RoomInfo {
  code: string;
  /** User id of the person in charge. */
  host: string;
  hostOnly: boolean;
  wait: boolean;
  /** Server time at which a scheduled party starts by itself. Gone once it has. */
  startsAt?: number;
}

export type Hello = {
  t: 'hello';
  v: number;
  token: string;
  device: Device;
  watching: boolean;
  /** When this connection was begun. One that was stuck on the way must not take the place of a newer one. */
  at?: number;
  /** What happened to the connection before this one, for the log. */
  why?: string;
  /** Join this party... */
  code?: string;
  /** ...as the member this device was before the connection dropped. */
  member?: { id: string; key: string };
  /** Or start a new one. */
  create?: { item: string; pos: number };
};
export type Command =
  | { t: 'play' }
  | { t: 'pause'; pos: number }
  | { t: 'seek'; pos: number }
  | { t: 'rate'; rate: number }
  | { t: 'item'; item: string; from: string; pos?: number }
  /** Play this entry of the queue now. */
  | { t: 'next'; id: string }
  /** The video finished: the queue goes on with what comes next, or the party stops here. */
  | { t: 'ended'; item: string; pos: number };
export type ClientMsg =
  | Hello
  | Command
  | { t: 'ping'; c: number; rtt?: number }
  | { t: 'status'; s: Status; epoch: number; pos: number }
  | { t: 'watching'; on: boolean }
  | { t: 'chat'; text: string }
  | { t: 'react'; e: string }
  | { t: 'settings'; hostOnly?: boolean; wait?: boolean }
  | { t: 'host'; user: string }
  | { t: 'kick'; user: string }
  | { t: 'queue-add'; items: string[]; first?: boolean }
  | { t: 'queue-remove'; id: string }
  | { t: 'queue-move'; id: string; to: number }
  /** Joins the voice chat, or changes `muted` or `cam`. Without `sid`: leaves it. */
  | { t: 'voice'; sid?: string; muted?: boolean; cam?: boolean }
  /** Passed on to one other member, for setting up the direct connection between the two. */
  | { t: 'signal'; to: string; data: unknown }
  /** Members heard over a direct connection. The sound of everyone else has to come through the server. */
  | { t: 'direct'; from: string[] }
  /** Bytes of sound received over this connection so far. */
  | { t: 'heard'; n: number }
  | { t: 'leave' }
  | { t: 'end' };

export type ErrorCode = 'auth' | 'busy' | 'gone' | 'full' | 'kicked' | 'ended' | 'replaced' | 'limit' | 'version';
export type ServerMsg =
  | { t: 'welcome'; me: string; key: string; now: number; info: RoomInfo; state: PartyState; members: Member[]; log: LogEntry[]; queue: QueueEntry[] }
  | { t: 'pong'; c: number; s: number }
  /** Nothing to say, but still here. */
  | { t: 'beat' }
  | { t: 'heard'; n: number }
  | { t: 'state'; state: PartyState }
  | { t: 'members'; info: RoomInfo; members: Member[] }
  | { t: 'log'; entry: LogEntry }
  | { t: 'react'; user: string; name: string; e: string }
  | { t: 'queue'; queue: QueueEntry[] }
  | { t: 'signal'; from: string; sid: string; data: unknown }
  /** Whether anyone needs this member's sound through the server. */
  | { t: 'uplink'; on: boolean }
  | { t: 'voice-full' }
  | { t: 'error'; code: ErrorCode };

/** Answer of GET /watch-party/room/<code> and, as a list, GET /watch-party/mine. */
export interface PartySummary {
  code: string;
  item: string;
  host: string;
  names: string[];
  phase: Phase;
  started: boolean;
  startsAt?: number;
  /** Who said they are coming, for a scheduled party. */
  going: string[];
  /** Whether the person asking is one of them. */
  coming: boolean;
  /** Whether the person asking is the host. */
  yours: boolean;
}

/**
 * Sound that goes through the server travels as binary messages: a frame of 40 ms (see src/lib/voiceCodec.ts), and on
 * the way to a listener the id of the person talking in front of it.
 */
/**
 * Both ends confirm the sound they received after this many bytes. With more than SOUND_BEHIND unconfirmed (3 seconds of
 * one person), frames are left out: otherwise a slow network holds up everything else behind sound that is late anyway.
 */
export const SOUND_ACK = 6000;
export const SOUND_BEHIND = 24_000;
export const VOICE_ID = 12;
export const VOICE_FRAME_MAX = 1000;
