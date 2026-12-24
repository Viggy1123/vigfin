import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createHub } from '../../party/hub';
import type { ClientMsg, ServerMsg } from '../../party/protocol';

// Roku talks to the watch party service over plain web requests

let server: http.Server;
let hub: ReturnType<typeof createHub>;
let base = '';
beforeEach(async () => {
  server = http.createServer((req, res) => {
    if (hub.handle(req, res)) return;
    const name = req.headers.authorization?.match(/Token="t-(\w+)"/)?.[1];
    res.writeHead(name ? 200 : 401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ Id: name, Name: name }));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  hub = createHub({ jellyfin: base });
});
afterEach(() => {
  hub.stop();
  server.closeAllConnections();
  server.close();
});

interface Answer {
  line: string;
  closed: boolean;
  messages: ServerMsg[];
}
const post = (body: object) => fetch(`${base}/watch-party/line`, { method: 'POST', body: JSON.stringify(body) });
class Tv {
  line = '';
  got: ServerMsg[] = [];
  closed = false;
  async ask(...messages: ClientMsg[]) {
    const r = await post({ ...(this.line ? { line: this.line } : {}), wait: true, messages });
    const a = (await r.json()) as Answer;
    this.line = a.line;
    this.closed = a.closed;
    this.got.push(...a.messages);
  }
  tell = (...messages: ClientMsg[]) => post({ line: this.line, messages });
  async until<T extends ServerMsg['t']>(t: T) {
    for (let i = 0; i < 20; i++) {
      const at = this.got.findIndex((m) => m.t === t);
      if (at >= 0) return this.got.splice(at, 1)[0] as Extract<ServerMsg, { t: T }>;
      await this.ask();
    }
    throw new Error(`no ${t}`);
  }
}
const hello = (name: string, o: { code?: string; member?: { id: string; key: string } } = {}): ClientMsg => ({
  t: 'hello', v: 1, token: `t-${name}`, device: 'tv', watching: true, ...(o.code ? o : { create: { item: 'm1', pos: 0 } }),
});

it('carries a party both ways', async () => {
  const ann = new Tv();
  await ann.ask(hello('ann'));
  const { info } = await ann.until('welcome');
  const bob = new Tv();
  await bob.ask(hello('bob', { code: info.code }));
  await bob.until('welcome');
  ann.got = [];
  const waiting = ann.until('react');
  await bob.tell({ t: 'react', e: '🍿' });
  expect(await waiting).toMatchObject({ name: 'bob', e: '🍿' });
  await bob.tell({ t: 'leave' });
  await bob.ask();
  expect(bob.closed).toBe(true);
  expect(hub.rooms.get(info.code)!.online()).toHaveLength(1);
});

it('says why it refuses, and takes back a device whose line was lost', async () => {
  const eve = new Tv();
  await eve.ask({ ...hello('eve'), token: '' } as ClientMsg);
  expect(await eve.until('error')).toMatchObject({ code: 'auth' });

  const ann = new Tv();
  await ann.ask(hello('ann'));
  const { info, me, key } = await ann.until('welcome');
  hub.cut();
  expect(hub.rooms.get(info.code)!.online()).toHaveLength(0);
  const back = new Tv();
  await back.ask(hello('ann', { code: info.code, member: { id: me, key } }));
  expect(await back.until('welcome')).toMatchObject({ me });
  expect((await post({ line: 'nonsense', wait: true })).status).toBe(410);
  expect((await post([])).status).toBe(200);
  expect((await fetch(`${base}/watch-party/line`, { method: 'POST', body: '{' })).status).toBe(400);
});
