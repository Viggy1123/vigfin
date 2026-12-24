import http from 'node:http';
import { createHub } from './hub';

// Keeps watch parties in step. Runs inside the Vigfin container next to nginx, which passes /watch-party/ to it.

const hub = createHub({
  jellyfin: (process.env.JELLYFIN_URL ?? 'http://192.168.86.27:8096').replace(/\/$/, ''),
  file: process.env.PARTY_FILE,
  log: (m) => console.log(`[watch party] ${m}`),
});
const server = http.createServer((req, res) => {
  if (!hub.handle(req, res)) res.writeHead(404).end();
});
server.on('upgrade', hub.upgrade);
server.listen(Number(process.env.PARTY_PORT ?? 8790), process.env.PARTY_HOST ?? '127.0.0.1');
const quit = () => {
  hub.stop();
  process.exit(0);
};
process.on('SIGTERM', quit);
process.on('SIGINT', quit);
