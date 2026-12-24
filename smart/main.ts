import http from 'node:http';
import { createSmart } from './smart';

// Picks titles for the TV apps. Runs inside the Vigfin container next to nginx, which passes /smart/ to it.
// A process of its own, so that going through a big library never holds up a watch party.

const at = (name: string, port: number) => (process.env[name] ?? `http://192.168.86.27:${port}`).replace(/\/$/, '');
const smart = createSmart({ jellyfin: at('JELLYFIN_URL', 8096), seerr: at('SEERR_URL', 5055), log: (m) => console.log(`[picks] ${m}`) });
http
  .createServer((req, res) => {
    if (!smart.handle(req, res)) res.writeHead(404).end();
  })
  .listen(Number(process.env.SMART_PORT ?? 8791), process.env.SMART_HOST ?? '127.0.0.1');
process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
