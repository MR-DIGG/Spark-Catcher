// Starts the real PC app the way Truly does (in the background), runs a few
// commands through the Truly connection, and asks it to close. Used on the
// Windows build in GitHub and on a developer's computer.
//
//   node scripts/smoke-desktop.mjs                      (runs `electron .`)
//   node scripts/smoke-desktop.mjs "path/to/Spark Catcher Studio.exe"
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const exe = process.argv[2];
const home = mkdtempSync(path.join(tmpdir(), 'spark-smoke-'));
const secret = 'smoke-test-secret-0123456789abcdef';
const port = 7471;
const noticePort = 7472;
const base = `http://127.0.0.1:${port}`;
const fail = (msg) => {
  console.error(`SMOKE TEST FAILED: ${msg}`);
  process.exit(1);
};

// A stand-in for Truly that collects notices.
const notices = [];
const fakeTruly = http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.headers['x-truly-secret'] === secret) notices.push(JSON.parse(body));
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    });
  })
  .listen(noticePort, '127.0.0.1');

const env = { ...process.env, SPARK_CATCHER_HOME: home, SPARK_CATCHER_TRULY_SECRET: secret, SPARK_CATCHER_TRULY_PORT: String(port), SPARK_CATCHER_NOTICE_PORT: String(noticePort), SPARK_CATCHER_DEBUG: '1' };
const command = exe ?? createRequire(import.meta.url)('electron');
const noSandbox = process.platform === 'linux' ? ['--no-sandbox'] : [];
const args = exe ? ['--truly-background', ...noSandbox] : ['.', '--truly-background', ...noSandbox];
const child = spawn(command, args, { env, stdio: 'inherit' });
let exited = false;
child.on('exit', (code) => {
  exited = true;
  console.log(`App closed (code ${code}).`);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(action, a = {}) {
  const res = await fetch(`${base}/truly/v1/actions/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Truly-Secret': secret },
    body: JSON.stringify({ truly_connection: 1, request_id: String(Date.now()), action, args: a }),
  });
  const reply = await res.json();
  if (!reply.ok) fail(`${action}: ${reply.error}`);
  console.log(`✓ ${action}: ${reply.summary}`);
  return reply;
}

// 1. It gets ready within 40 seconds.
let ready = false;
for (let i = 0; i < 80 && !ready && !exited; i++) {
  await sleep(500);
  ready = await fetch(`${base}/truly/v1/health`, { headers: { 'X-Truly-Secret': secret } })
    .then((r) => r.ok)
    .catch(() => false);
}
if (!ready) fail('the app never answered the health check');
console.log('✓ health check');

// 2. A few commands, including a voice memo (read by the hidden studio page).
const rate = 16000;
const tones = [220, 261.63, 329.63, 220, 261.63, 329.63, 392, 329.63];
const samples = new Int16Array(rate * (0.5 * tones.length + 1));
tones.forEach((f, i) => {
  for (let t = 0; t < rate * 0.45; t++) samples[Math.round(rate * (0.5 + 0.5 * i)) + t] = Math.round(12000 * Math.sin((2 * Math.PI * f * t) / rate));
});
const wav = Buffer.alloc(44 + samples.byteLength);
wav.write('RIFF', 0);
wav.writeUInt32LE(36 + samples.byteLength, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24);
wav.writeUInt32LE(rate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(samples.byteLength, 40);
Buffer.from(samples.buffer).copy(wav, 44);
const memo = path.join(home, 'memo.wav');
writeFileSync(memo, wav);

await call('create_project', { title: 'Smoke test', key: 'A minor', voice_memo: memo });
let notes = 0;
for (let i = 0; i < 60 && notes === 0 && notices.length === 0; i++) {
  await sleep(1000);
  const part = await call('read_part', { project: 'Smoke test', part: '1' });
  notes = (part.output.match(/\d+:\d+(\.\d+)? [A-G]/g) ?? []).length;
}
if (notes < 4) fail(`the voice memo gave ${notes} notes. Notices: ${JSON.stringify(notices)}`);
console.log(`✓ voice memo turned into ${notes} notes`);
await call('set_chords', { project: 'Smoke test', part: '1', chords: 'Am | C | Em | Am' });
await call('set_song_details', { project: 'Smoke test', tempo: 100 });
await call('export_midi', { project: 'Smoke test' });
await call('export_lead_sheet', { project: 'Smoke test' });
await call('delete_project', { project: 'Smoke test' });
await call('restore_project', { project: 'Smoke test' });
const exports = readdirSync(path.join(home, 'Exports'));
if (!exports.includes('smoke-test.mid') || !exports.includes('smoke-test.musicxml')) fail(`exports missing: ${exports}`);
for (let i = 0; i < 10 && !notices.some((n) => n.name === 'tune_ready'); i++) await sleep(500);
if (!notices.some((n) => n.name === 'tune_ready')) fail('no tune_ready notice reached Truly');
console.log(`✓ notice: ${notices.find((n) => n.name === 'tune_ready').message}`);
if (!existsSync(path.join(home, 'Songs'))) fail('no Songs folder');

// 3. Truly asks it to close; it closes within 10 seconds.
await fetch(`${base}/truly/v1/quit`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Truly-Secret': secret }, body: '{"truly_connection":1,"reason":"idle"}' });
for (let i = 0; i < 20 && !exited; i++) await sleep(500);
if (!exited) {
  child.kill();
  fail('the app did not close when asked');
}
fakeTruly.close();
console.log('SMOKE TEST PASSED');
