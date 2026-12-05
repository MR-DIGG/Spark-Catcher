/**
 * The connection file Truly reads (truly-connection.toml), the secret the
 * two programs share, and notices sent to Truly.
 */
import { promises as fs } from 'node:fs';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { COMMANDS, NOTICES } from './spec';

export const CONNECTION_ID = 'spark_catcher_studio';
export const DEFAULT_PORT = 7461;
export const TRULY_PORT = 7342;

const q = (s: string) => JSON.stringify(s);

export function connectionToml(options: { secret: string; startPath: string; port: number }): string {
  const out: string[] = [
    '# Spark Catcher Studio <-> Truly. Written by Spark Catcher Studio; it rewrites this file only if it changes.',
    'truly_connection = 1',
    '',
    `id = ${q(CONNECTION_ID)}`,
    'name = "Spark Catcher Studio"',
    'description = "Ian\'s songwriting studio. Finds, reads, creates and edits song projects (tune, chords, lyrics, key, tempo, song shape) and saves lead sheets and MIDI files."',
    'maker = "Spark Catcher"',
    `secret = ${q(options.secret)}`,
    'uses_internet = false',
    '',
    '[reach]',
    'kind = "http"',
    `url = ${q(`http://127.0.0.1:${options.port}`)}`,
    `start = ${q(options.startPath.replace(/\\/g, '/'))}`,
    'start_args = ["--truly-background"]',
    'start_wait_s = 20',
    'close_after_idle_s = 120',
  ];
  for (const c of COMMANDS) {
    out.push('', '[[actions]]', `name = ${q(c.name)}`, `description = ${q(c.description)}`, `effect = ${q(c.effect)}`);
    if (c.timeout_s) out.push(`timeout_s = ${c.timeout_s}`);
    for (const [name, arg] of Object.entries(c.args)) {
      out.push(`[actions.args.${name}]`, `type = ${q(arg.type)}`, `required = ${arg.required}`, `help = ${q(arg.help)}`);
    }
  }
  for (const n of NOTICES) out.push('', '[[notices]]', `name = ${q(n.name)}`, `description = ${q(n.description)}`);
  return out.join('\n') + '\n';
}

/** The secret, made once on this PC and kept in the app's own settings folder. */
export async function loadOrMakeSecret(settingsDir: string): Promise<string> {
  const file = path.join(settingsDir, 'truly-secret.txt');
  try {
    const s = (await fs.readFile(file, 'utf8')).trim();
    if (s.length >= 24) return s;
  } catch {
    // made below
  }
  const secret = randomBytes(24).toString('base64url'); // 32 characters
  await fs.mkdir(settingsDir, { recursive: true });
  await fs.writeFile(file, secret + '\n', { mode: 0o600 });
  return secret;
}

/** Truly's connections folder, when Truly is installed in the usual place. */
export function trulyConnectionsDir(documentsDir: string): string {
  return path.join(documentsDir, 'Claude', 'Projects', 'Truly', 'connections');
}

/**
 * Writes the connection file into Truly's folder, if Truly is there. The file
 * is only rewritten when its content changes, because Truly turns a changed
 * connection off until Ian approves it again.
 */
export async function writeConnectionFile(documentsDir: string, toml: string): Promise<string | null> {
  const truly = path.dirname(trulyConnectionsDir(documentsDir));
  try {
    if (!(await fs.stat(truly)).isDirectory()) return null;
  } catch {
    return null;
  }
  const dir = path.join(trulyConnectionsDir(documentsDir), CONNECTION_ID);
  const file = path.join(dir, 'truly-connection.toml');
  try {
    if ((await fs.readFile(file, 'utf8')) === toml) return file;
  } catch {
    // not there yet
  }
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, toml);
  return file;
}

/** Tells Truly something. Fails quietly if Truly isn't running. */
export function sendNotice(secret: string, name: string, message: string, port = TRULY_PORT): Promise<boolean> {
  const body = JSON.stringify({ name, message: message.slice(0, 500) });
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: `/v1/connections/${CONNECTION_ID}/notice`,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Truly-Secret': secret },
        timeout: 5000,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end(body);
  });
}
