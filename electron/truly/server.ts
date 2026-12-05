/**
 * The little web server Truly talks to, on this PC only (127.0.0.1).
 *
 *   GET  /truly/v1/health            → {"ok": true}
 *   POST /truly/v1/actions/<command> → {"ok", "summary", "output"} or {"ok": false, "error"}
 *   POST /truly/v1/quit              → {"ok": true}, then the app closes (if Truly started it)
 *
 * Every request must carry the shared secret. Requests from web pages are
 * refused, so a website open in a browser can't drive the app.
 */
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { runCommand, type Context, type Reply } from './commands';
import { COMMANDS } from './spec';

export interface ServerOptions {
  port: number;
  secret: string;
  context: Context;
  /** Truly asked the app to close. */
  onQuit: (reason: string) => void;
  /** Called on every request, so the app knows Truly is using it. */
  onActivity?: () => void;
}

const MAX_BODY = 1_000_000;
const TIMEOUT_CAP_S = 30;

function sameSecret(given: string | undefined, secret: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

function readBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too big'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('not JSON'));
      }
    });
    req.on('error', reject);
  });
}

export function startServer(options: ServerOptions): Promise<http.Server> {
  // Commands run one at a time, so two changes never interleave.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
  };

  const server = http.createServer(async (req, res) => {
    try {
      // Web pages always send an Origin header; Truly doesn't.
      if (req.headers.origin) return send(res, 403, { ok: false, error: 'Requests from web pages are not allowed.' });
      const secret = req.headers['x-truly-secret'];
      if (!sameSecret(Array.isArray(secret) ? secret[0] : secret, options.secret)) {
        return send(res, 403, { ok: false, error: 'Wrong or missing secret.' });
      }
      options.onActivity?.();
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/truly/v1/health') return send(res, 200, { ok: true });
      if (req.method === 'POST' && url.pathname === '/truly/v1/quit') {
        const body = (await readBody(req).catch(() => ({}))) as { reason?: unknown };
        send(res, 200, { ok: true });
        options.onQuit(typeof body.reason === 'string' ? body.reason : 'asked');
        return;
      }
      const m = /^\/truly\/v1\/actions\/([a-z0-9_]+)$/.exec(url.pathname);
      if (req.method === 'POST' && m) {
        let body: { args?: unknown; action?: unknown };
        try {
          body = (await readBody(req)) as typeof body;
        } catch {
          return send(res, 400, { ok: false, error: 'The request was not readable JSON.' });
        }
        const name = m[1];
        const spec = COMMANDS.find((c) => c.name === name);
        const limit = Math.min(TIMEOUT_CAP_S, spec?.timeout_s ?? TIMEOUT_CAP_S) * 1000;
        const reply = await enqueue(() =>
          Promise.race<Reply>([
            runCommand(options.context, name, body?.args ?? {}),
            new Promise<Reply>((resolve) =>
              setTimeout(() => resolve({ ok: false, error: 'Spark Catcher took too long to answer. The command may still finish.' }), limit - 500),
            ),
          ]),
        );
        return send(res, 200, reply);
      }
      send(res, 404, { ok: false, error: 'Not found.' });
    } catch (e) {
      if (!res.headersSent) send(res, 500, { ok: false, error: `Something went wrong in Spark Catcher: ${e instanceof Error ? e.message : String(e)}` });
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}

export function serverPort(server: http.Server): number {
  return (server.address() as AddressInfo).port;
}
