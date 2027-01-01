import { useSyncExternalStore } from 'react';
import { getParty, onPartyEvent, send, sendSound, subscribeParty, type Member } from './party';
import { decode, Encoder, loudness } from './voiceCodec';
import workletUrl from './voiceWorklet?worker&url';
import { VOICE_ID } from '../../party/protocol';

/*
  Voice chat of a watch party. Everyone's sound goes to everyone else directly (WebRTC) where the two networks allow
  it, and through the server where they don't. It starts through the server, so people are heard at once, and moves to
  the direct connection as soon as that stands; when that breaks, it falls back the same way.
  Cameras only go directly: pictures are too much for the server's connection.
  Like the party itself it lives outside React, so it goes on when the player closes.
*/

const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
/** Louder than this counts as talking. */
const LOUD = 0.012;
const HANG = 600;

export interface Voice {
  status: 'off' | 'joining' | 'on';
  muted: boolean;
  /** Push to talk: the microphone is only open while the button (or V) is held. */
  ptt: boolean;
  held: boolean;
  /** User ids of those talking right now, this person included. */
  talking: string[];
  /** Members whose sound still comes through the server. */
  relayed: string[];
  mics: { id: string; name: string }[];
  mic: string;
  /** The camera: 'starting' until the browser hands it over. */
  cam: 'off' | 'starting' | 'on';
  cams: { id: string; name: string }[];
  camId: string;
  /** Everyone's picture that is on, by member id, my own included. */
  pictures: Record<string, MediaStream>;
  /** How loud all the others are together: 0 to 2. */
  people: number;
  /** Make the movie quieter while others talk. */
  duck: boolean;
  error: string;
}

const stored = (k: string) => {
  try {
    return localStorage.getItem(`vigfin.voice.${k}`) ?? '';
  } catch {
    return '';
  }
};
const store = (k: string, v: string) => {
  try {
    localStorage.setItem(`vigfin.voice.${k}`, v);
  } catch {
    /* private mode: only for now, then */
  }
};

let voice: Voice = { status: 'off', muted: false, ptt: stored('ptt') === '1', held: false, talking: [], relayed: [], mics: [], mic: stored('mic'), cam: 'off', cams: [], camId: stored('cam'), pictures: {}, people: Number(stored('people') || 1), duck: stored('duck') !== '0', error: '' };
const subs = new Set<() => void>();
function set(v: Partial<Voice>) {
  voice = { ...voice, ...v };
  subs.forEach((f) => f());
}
export const subscribeVoice = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const getVoice = () => voice;
export const useVoice = () => useSyncExternalStore(subscribeVoice, getVoice);

/** How loud each person is for me: 0 to 2, by user id. */
export const personVolume = (user: string) => Number(stored(`vol.${user}`) || 1);
export function setPersonVolume(user: string, x: number) {
  store(`vol.${user}`, String(x));
  for (const p of peers.values()) if (p.user === user) p.out.gain.value = x;
}

/** How loud all the others are together, next to the movie. */
export function setPeople(x: number) {
  store('people', String(x));
  if (master) master.gain.value = x;
  set({ people: x });
}

interface Peer {
  id: string;
  user: string;
  sid: string;
  out: GainNode;
  meter: AnalyserNode;
  pc?: RTCPeerConnection;
  /** Their picture. Only shown while they say their camera is on. */
  picture?: MediaStream;
  /** Heard over the direct connection. */
  direct: boolean;
  /** Number of the last offer, so a late answer to an earlier one is not taken for it. */
  n: number;
  offered: number;
  retry: number;
  retryTimer: number;
  el?: HTMLAudioElement;
  give?: AudioWorkletNode;
  /** Signals are handled one after the other. */
  chain: Promise<unknown>;
  loudAt: number;
  loudFor: number;
}

const peers = new Map<string, Peer>();
let ctx: AudioContext | null = null;
let sid = '';
let room = '';
let stream: MediaStream | null = null;
let micNodes: AudioNode[] = [];
let micMeter: AnalyserNode | null = null;
let hush: GainNode | null = null;
let master: GainNode | null = null;
let camera: MediaStreamTrack | null = null;
let worklet = false;
let uplink = false;
let meterTimer = 0;
let selfLoudAt = 0;
/** The server has us in the voice chat. */
let joined = false;
let round = 0; // goes up when voice stops, so that steps still underway notice

const live = () => !voice.muted && (!voice.ptt || voice.held);
const announce = () => send({ t: 'voice', sid, muted: voice.muted, cam: voice.cam === 'on' });

// ---------- in and out ----------

const WHY: Record<string, string> = {
  NotAllowedError: 'Vigfin may not use the microphone. Allow it in the browser (next to the address), then try again.',
  NotFoundError: 'No microphone was found.',
  NotReadableError: 'Another app is using the microphone.',
};

/** Browsers only hand out the microphone on HTTPS pages. */
export const voicePossible = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined';

const listen = (mic: string) =>
  navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(mic ? { deviceId: { ideal: mic } } : {}) } });

/** Call this from a tap: phones only start sound then. */
export async function joinVoice(withCamera = false) {
  if (voice.status !== 'off' || getParty().status !== 'on') return;
  const mine = ++round;
  set({ status: 'joining', error: '' });
  const c = new AudioContext({ latencyHint: 'interactive' });
  ctx = c;
  c.resume().catch(() => {});
  try {
    const [s] = await Promise.all([
      listen(voice.mic),
      // without it only direct connections work, which is still better than nothing
      (c.audioWorklet?.addModule(workletUrl) ?? Promise.reject()).then(
        () => (worklet = true),
        () => (worklet = false),
      ),
    ]);
    if (mine !== round || getParty().status === 'off') return s.getTracks().forEach((t) => t.stop());
    stream = s;
  } catch (e) {
    if (mine !== round) return;
    stopVoice(WHY[(e as DOMException).name] ?? "The microphone couldn't be started.");
    return;
  }
  hush = c.createGain();
  hush.gain.value = 0;
  hush.connect(c.destination);
  master = c.createGain();
  master.gain.value = voice.people;
  master.connect(c.destination);
  wireMic();
  joined = false;
  sid = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
  room = getParty().info.code;
  set({ status: 'on', held: false });
  announce();
  meterTimer = window.setInterval(measure, 100);
  void listMics();
  follow();
  if (withCamera) await setCamera(true);
}

export function stopVoice(error = '') {
  if (voice.status === 'off') return;
  round++;
  window.clearInterval(meterTimer);
  for (const p of [...peers.values()]) close(p);
  stream?.getTracks().forEach((t) => {
    t.onended = null;
    t.stop();
  });
  dropCamera();
  micNodes.forEach((n) => n.disconnect());
  micNodes = [];
  micMeter = null;
  ctx?.close().catch(() => {});
  ctx = stream = hush = master = null;
  uplink = false;
  sid = '';
  send({ t: 'voice' });
  set({ status: 'off', talking: [], relayed: [], held: false, cam: 'off', pictures: {}, error });
  setDuck(1);
}

// ---------- the microphone ----------

function wireMic() {
  const c = ctx!;
  const track = stream!.getAudioTracks()[0];
  micNodes.forEach((n) => n.disconnect());
  const src = c.createMediaStreamSource(stream!);
  micMeter = c.createAnalyser();
  micMeter.fftSize = 1024;
  src.connect(micMeter).connect(hush!); // silent, but some browsers only run what leads to the speakers
  micNodes = [src, micMeter];
  if (worklet) {
    // our frames can't hold anything above 8 kHz, and what is left there would come back as noise
    const low = [0.54, 1.3].map((q) => new BiquadFilterNode(c, { type: 'lowpass', frequency: 7000, Q: q }));
    const take = new AudioWorkletNode(c, 'take', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    const enc = new Encoder();
    let before: ArrayBuffer | null = null;
    let until = 0;
    take.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (!uplink || !live()) return void (before = null);
      const t = performance.now();
      if (loudness(e.data) > LOUD / 2) until = t + HANG;
      const f = enc.encode(e.data);
      if (t < until) {
        if (before) sendSound(before); // the start of a word, before it was loud enough to count
        before = null;
        sendSound(f);
      } else before = f;
    };
    src.connect(low[0]).connect(low[1]).connect(take).connect(hush!);
    micNodes.push(...low, take);
  }
  track.enabled = live();
  // unplugged, or taken away by a phone call: go on with whatever microphone there is
  track.onended = () => void useMic('');
  for (const p of peers.values()) p.pc?.getSenders()[0]?.replaceTrack(track).catch(() => {});
}

export async function useMic(id: string) {
  const mine = round;
  if (id) store('mic', id);
  set({ mic: id || voice.mic });
  if (voice.status !== 'on') return;
  try {
    const old = stream;
    const s = await listen(id);
    if (mine !== round) return s.getTracks().forEach((t) => t.stop());
    stream = s;
    wireMic();
    old?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    void listMics();
  } catch (e) {
    if (mine === round) stopVoice(WHY[(e as DOMException).name] ?? 'The microphone stopped working.');
  }
}
async function listMics() {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const cams = all.filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, name: d.label || `Camera ${i + 1}` }));
  const mics = all.filter((d) => d.kind === 'audioinput' && d.deviceId).map((d, i) => ({ id: d.deviceId, name: d.label || `Microphone ${i + 1}` }));
  set({ cams, mics, mic: stream?.getAudioTracks()[0]?.getSettings().deviceId ?? voice.mic });
}
if (typeof navigator !== 'undefined') navigator.mediaDevices?.addEventListener?.('devicechange', () => voice.status === 'on' && void listMics());

// ---------- the camera ----------

const CAM_WHY: Record<string, string> = {
  NotAllowedError: 'Vigfin may not use the camera. Allow it in the browser (next to the address), then try again.',
  NotFoundError: 'No camera was found.',
  NotReadableError: 'Another app is using the camera.',
};
function dropCamera() {
  if (!camera) return;
  camera.onended = null;
  camera.stop();
  camera = null;
}
/** Every picture goes to everyone separately, so the more people, the smaller it is. The movie needs the connection too. */
function fitPicture() {
  const n = peers.size;
  const [maxBitrate, scaleResolutionDownBy] = n < 2 ? [800_000, 1] : n < 4 ? [600_000, 1.5] : [300_000, 2.5];
  for (const p of peers.values()) {
    const s = pictureSender(p);
    const q = s?.getParameters();
    if (!s || !q?.encodings?.length || q.encodings[0].maxBitrate === maxBitrate) continue;
    Object.assign(q.encodings[0], { maxBitrate, scaleResolutionDownBy });
    s.setParameters(q).catch(() => {}); // then the browser decides by itself
  }
}
const pictureWay = (p: Peer) => p.pc?.getTransceivers().find((t) => t.receiver.track.kind === 'video');
const pictureSender = (p: Peer) => pictureWay(p)?.sender;
/** No new connection needed: the place for a picture is there from the start, and stays empty until now. */
const givePicture = (p: Peer) => pictureSender(p)?.replaceTrack(camera).then(fitPicture, () => {});

export async function setCamera(on: boolean, id = voice.camId) {
  if (voice.status !== 'on' || voice.cam === 'starting') return;
  const mine = round;
  if (!on) {
    dropCamera();
    set({ cam: 'off' });
  } else {
    const was = voice.cam;
    set({ cam: 'starting', error: '' });
    // most cameras can't be opened twice, for example by phones to switch from front to back
    dropCamera();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24, max: 30 }, ...(id ? { deviceId: { ideal: id } } : { facingMode: 'user' }) } });
      if (mine !== round) return s.getTracks().forEach((t) => t.stop());
      camera = s.getVideoTracks()[0];
      camera.onended = () => void setCamera(false); // unplugged, or taken away by the system
      const camId = camera.getSettings().deviceId ?? id;
      if (id) store('cam', camId);
      set({ cam: 'on', camId });
      void listMics(); // names only show once a camera is allowed
    } catch (e) {
      if (mine !== round) return;
      set({ cam: 'off', error: CAM_WHY[(e as DOMException).name] ?? "The camera couldn't be started." });
      if (was === 'off') return;
    }
  }
  for (const p of peers.values()) void givePicture(p);
  announce();
  showPictures();
}

/** Works out which pictures there are to see. */
function showPictures() {
  const party = getParty();
  const now: Voice['pictures'] = {};
  if (camera) now[party.me] = voice.pictures[party.me]?.getVideoTracks()[0] === camera ? voice.pictures[party.me] : new MediaStream([camera]);
  for (const p of peers.values()) if (p.direct && p.picture && party.members.find((m) => m.id === p.id)?.voice?.cam) now[p.id] = p.picture;
  const [a, b] = [Object.keys(now), Object.keys(voice.pictures)];
  if (a.length !== b.length || a.some((k) => now[k] !== voice.pictures[k])) set({ pictures: now });
}

const gate = () => stream?.getAudioTracks().forEach((t) => (t.enabled = live()));
export function setMuted(muted: boolean) {
  if (voice.status !== 'on') return;
  set({ muted });
  gate();
  announce();
}
export function hold(held: boolean) {
  if (voice.held === held || voice.status !== 'on') return;
  set({ held });
  gate();
}
export function setPtt(ptt: boolean) {
  store('ptt', ptt ? '1' : '0');
  set({ ptt, held: false });
  gate();
  // someone who turns it on wants to be heard when they press it
  if (ptt && voice.muted) setMuted(false);
}
export function setDucking(duck: boolean) {
  store('duck', duck ? '1' : '0');
  set({ duck });
}

// V: mute, or hold to talk
const typing = (e: KeyboardEvent) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'range' && (e.target as HTMLInputElement).type !== 'checkbox';
if (typeof window !== 'undefined') {
  addEventListener('keydown', (e) => {
    if (voice.status !== 'on' || e.key.toLowerCase() !== 'v' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (voice.ptt) hold(true);
    else setMuted(!voice.muted);
  });
  addEventListener('keyup', (e) => e.key.toLowerCase() === 'v' && voice.ptt && hold(false));
  addEventListener('blur', () => voice.ptt && hold(false));
  // phones pause sound during a call or when the app was out of sight
  const wake = () => ctx && ctx.state !== 'running' && !document.hidden && ctx.resume().catch(() => {});
  document.addEventListener('visibilitychange', wake);
  addEventListener('pointerdown', wake);
}

// ---------- the others ----------

/** Connect to whoever is in the voice chat now, and let go of whoever isn't. */
function follow() {
  const party = getParty();
  if (voice.status !== 'on') return;
  if (party.status === 'off' || (party.info.code && party.info.code !== room)) return stopVoice();
  if (party.status !== 'on') return; // reconnecting: direct connections just go on
  // the same person joined on another device, which took over
  const me = party.members.find((m) => m.id === party.me);
  if (me?.voice) joined = true;
  else if (joined && me) return stopVoice('Voice chat moved to your other device.');
  const there = new Map(party.members.filter((m) => m.voice && m.id !== party.me).map((m) => [m.id, m]));
  for (const p of [...peers.values()]) if (there.get(p.id)?.voice!.sid !== p.sid) close(p);
  for (const m of there.values()) if (!peers.has(m.id)) open(m);
  showPictures();
}

function open(m: Member) {
  const c = ctx!;
  const out = c.createGain();
  out.gain.value = personVolume(m.user);
  const meter = c.createAnalyser();
  meter.fftSize = 1024;
  meter.connect(out).connect(master!);
  const p: Peer = { id: m.id, user: m.user, sid: m.voice!.sid, out, meter, direct: false, n: 0, offered: -Infinity, retry: 0, retryTimer: 0, chain: Promise.resolve(), loudAt: 0, loudFor: 0 };
  peers.set(m.id, p);
  heardHow();
  if (typeof RTCPeerConnection === 'undefined') return;
  const pc = new RTCPeerConnection({ iceServers: STUN, bundlePolicy: 'max-bundle' });
  p.pc = pc;
  pc.addTrack(stream!.getAudioTracks()[0], stream!);
  const first = getParty().me < p.id; // one of the two has to begin
  if (first) pc.addTransceiver('video', { direction: 'sendrecv', streams: [stream!] });
  pc.ontrack = (e) => {
    const s = new MediaStream([e.track]);
    if (e.track.kind === 'video') {
      p.picture = s;
      return showPictures();
    }
    // Chrome only passes the sound on when some element plays it too, so a muted one does
    p.el = new Audio();
    p.el.muted = true;
    p.el.srcObject = s;
    p.el.play().catch(() => {});
    c.createMediaStreamSource(s).connect(meter);
  };
  let found: RTCIceCandidateInit[] = [];
  pc.onicecandidate = (e) => {
    if (!e.candidate) return;
    // they come in bursts: put those in one message
    if (!found.length)
      window.setTimeout(() => {
        signal(p, { found });
        found = [];
      }, 80);
    found.push(e.candidate.toJSON());
  };
  pc.onconnectionstatechange = () => {
    const direct = pc.connectionState === 'connected';
    if (direct) p.retry = 0;
    if (direct !== p.direct) {
      p.direct = direct;
      heardHow();
    }
    if (pc.connectionState === 'failed') offerSoon(p, 1000);
  };
  if (first) void givePicture(p);
  if (first) p.chain = p.chain.then(() => offer(p)).catch(() => {});
}

function close(p: Peer) {
  peers.delete(p.id);
  window.clearTimeout(p.retryTimer);
  if (p.pc) {
    p.pc.onconnectionstatechange = p.pc.onicecandidate = p.pc.ontrack = null;
    p.pc.close();
  }
  if (p.el) p.el.srcObject = null;
  p.give?.port.postMessage('stop');
  p.give?.disconnect();
  p.meter.disconnect();
  p.out.disconnect();
  if (voice.status === 'on') heardHow();
}

/** Tell the server whose sound it still has to pass on. */
function heardHow() {
  const all = [...peers.values()];
  send({ t: 'direct', from: all.filter((p) => p.direct).map((p) => p.id) });
  set({ relayed: all.filter((p) => !p.direct).map((p) => p.id) });
  fitPicture();
  showPictures();
}

interface Signal {
  /** Voice session of the receiver this is meant for. */
  for: string;
  n?: number;
  sdp?: RTCSessionDescriptionInit;
  found?: RTCIceCandidateInit[];
}
const signal = (p: Peer, d: Omit<Signal, 'for'>) => peers.get(p.id) === p && send({ t: 'signal', to: p.id, data: { for: p.sid, ...d } satisfies Signal });

async function offer(p: Peer) {
  const pc = p.pc;
  if (!pc || peers.get(p.id) !== p) return;
  p.offered = performance.now();
  await pc.setLocalDescription(await pc.createOffer({ iceRestart: p.n > 0 }));
  signal(p, { n: ++p.n, sdp: { type: 'offer', sdp: pc.localDescription!.sdp } });
  // no luck, or the message got lost: keep trying, less and less often. The server passes the sound on meanwhile.
  offerSoon(p, Math.min(120_000, 12_000 * 2 ** p.retry++));
}
function offerSoon(p: Peer, ms: number) {
  if (!p.n) return; // the other side begins
  window.clearTimeout(p.retryTimer);
  p.retryTimer = window.setTimeout(() => {
    if (!p.direct && getParty().status === 'on') p.chain = p.chain.then(() => offer(p)).catch(() => {});
    else if (!p.direct) offerSoon(p, 5000);
  }, ms);
}

async function onSignal(p: Peer, d: Signal) {
  const pc = p.pc;
  if (!pc || peers.get(p.id) !== p) return;
  if (d.sdp?.type === 'offer') {
    await pc.setRemoteDescription(d.sdp);
    // the place for a picture that the other side made: use it both ways
    const way = pictureWay(p);
    if (way && way.direction !== 'sendrecv') {
      way.direction = 'sendrecv';
      way.sender.setStreams?.(stream!);
    }
    void givePicture(p);
    await pc.setLocalDescription(await pc.createAnswer());
    signal(p, { n: d.n, sdp: { type: 'answer', sdp: pc.localDescription!.sdp } });
  } else if (d.sdp?.type === 'answer') {
    if (d.n === p.n && pc.signalingState === 'have-local-offer') await pc.setRemoteDescription(d.sdp);
  }
  // some belong to an earlier attempt, and are refused
  for (const f of d.found ?? []) await pc.addIceCandidate(f).catch(() => {});
}

function onSound(data: ArrayBuffer) {
  const p = peers.get(String.fromCharCode(...new Uint8Array(data, 0, Math.min(VOICE_ID, data.byteLength))));
  if (!p || p.direct || !worklet || !ctx) return;
  if (!p.give) {
    p.give = new AudioWorkletNode(ctx, 'give', { numberOfInputs: 0, outputChannelCount: [1] });
    p.give.connect(p.meter);
  }
  const pcm = decode(data.slice(VOICE_ID));
  p.give.port.postMessage(pcm, [pcm.buffer as ArrayBuffer]);
}

subscribeParty(follow);
onPartyEvent((e) => {
  if (e.type === 'welcome') {
    // the seat may still say "in voice" from before the page was reloaded
    if (voice.status === 'on') {
      uplink = false;
      announce();
      heardHow();
      // what was being arranged for a direct connection may have been lost on the way
      for (const p of peers.values()) {
        if (p.direct) continue;
        p.retry = 0;
        offerSoon(p, 500);
      }
    } else send({ t: 'voice' });
  } else if (voice.status !== 'on') return;
  else if (e.type === 'sound') onSound(e.data);
  else if (e.type === 'voice') {
    const m = e.msg;
    if (m.t === 'uplink') uplink = m.on;
    else if (m.t === 'voice-full') stopVoice('The voice chat is full.');
    else {
      const p = peers.get(m.from);
      const d = m.data as Signal;
      if (p?.sid === m.sid && d?.for === sid) p.chain = p.chain.then(() => onSignal(p, d)).catch(() => {});
    }
  }
});

// ---------- who is talking, and the movie making room for it ----------

const wave = new Float32Array(1024);
function level(a: AnalyserNode) {
  a.getFloatTimeDomainData(wave);
  return loudness(wave);
}
function measure() {
  const t = performance.now();
  if (micMeter && live() && level(micMeter) > LOUD) selfLoudAt = t;
  const now = new Set<string>();
  const me = getParty().members.find((m) => m.id === getParty().me);
  if (me && t - selfLoudAt < HANG && live()) now.add(me.user);
  let others = false;
  for (const p of peers.values()) {
    if (level(p.meter) > LOUD) {
      p.loudAt = t;
      p.loudFor++;
    } else if (t - p.loudAt > 250) p.loudFor = 0;
    if (t - p.loudAt >= HANG) continue;
    now.add(p.user);
    // a cough or a click isn't worth turning the movie down for
    if (p.loudFor > 1) others = true;
  }
  if (now.size !== voice.talking.length || voice.talking.some((u) => !now.has(u))) set({ talking: [...now] });
  if (others) duckUntil = t + 900;
  setDuck(voice.duck && t < duckUntil ? 0.35 : 1);
}
let duckUntil = 0;
let duck = 1;
let duckTimer = 0;
const duckSubs = new Set<() => void>();
/** What to multiply the movie's volume with. */
export const duckLevel = () => duck;
export function onDuck(f: () => void) {
  duckSubs.add(f);
  return () => void duckSubs.delete(f);
}
let duckTo = 1;
function setDuck(to: number) {
  if (to === duckTo) return;
  duckTo = to;
  window.clearInterval(duckTimer);
  duckTimer = window.setInterval(() => {
    // down quickly, back up gently
    duck = to < duck ? Math.max(to, duck - 0.12) : Math.min(to, duck + 0.04);
    duckSubs.forEach((f) => f());
    if (duck === to) window.clearInterval(duckTimer);
  }, 40);
}
