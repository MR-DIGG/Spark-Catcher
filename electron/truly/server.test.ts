// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { parse } from 'smol-toml';
import { SongStore } from '../store';
import { serverPort, startServer } from './server';
import { connectionToml, loadOrMakeSecret, writeConnectionFile } from './connection';
import { COMMANDS } from './spec';

const SECRET = 'a-test-secret-that-is-long-enough-123';
let dir: string;
let server: http.Server;
let quits: string[];
let base: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'spark-srv-'));
  const store = new SongStore(dir);
  await store.init();
  quits = [];
  server = await startServer({ port: 0, secret: SECRET, context: { store }, onQuit: (r) => quits.push(r) });
  base = `http://127.0.0.1:${serverPort(server)}`;
});
afterEach(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

const post = (p: string, body: unknown, headers: Record<string, string> = { 'X-Truly-Secret': SECRET }) =>
  fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

describe('the Truly server', () => {
  it('answers the health check only with the secret', async () => {
    expect((await fetch(base + '/truly/v1/health', { headers: { 'X-Truly-Secret': SECRET } })).status).toBe(200);
    expect((await fetch(base + '/truly/v1/health')).status).toBe(403);
    expect((await fetch(base + '/truly/v1/health', { headers: { 'X-Truly-Secret': 'wrong' } })).status).toBe(403);
  });

  it('refuses requests from web pages', async () => {
    const res = await fetch(base + '/truly/v1/health', { headers: { 'X-Truly-Secret': SECRET, Origin: 'https://example.com' } });
    expect(res.status).toBe(403);
  });

  it('runs commands and answers in Truly\'s format', async () => {
    const made = await (await post('/truly/v1/actions/create_project', { truly_connection: 1, request_id: 'r1', action: 'create_project', args: { title: 'Hey' } })).json();
    expect(made).toMatchObject({ ok: true, summary: 'Started the song "Hey"' });
    const list = await (await post('/truly/v1/actions/list_projects', { args: {} })).json();
    expect(list.output).toContain('"Hey"');
    const bad = await (await post('/truly/v1/actions/rename_project', { args: {} })).json();
    expect(bad).toEqual({ ok: false, error: expect.stringContaining('I need "') });
    expect((await post('/truly/v1/actions/nope', { args: {} }).then((r) => r.json())).ok).toBe(false);
  });

  it('passes on a request to quit', async () => {
    expect((await post('/truly/v1/quit', { truly_connection: 1, reason: 'idle' })).status).toBe(200);
    expect(quits).toEqual(['idle']);
  });
});

describe('the connection file', () => {
  it('is valid and lists every command', () => {
    const toml = parse(connectionToml({ secret: SECRET, startPath: 'C:\\Apps\\Spark Catcher Studio.exe', port: 7461 })) as Record<string, any>;
    expect(toml.truly_connection).toBe(1);
    expect(toml.id).toBe('spark_catcher_studio');
    expect(toml.uses_internet).toBe(false);
    expect(toml.reach).toMatchObject({ kind: 'http', url: 'http://127.0.0.1:7461', start: 'C:/Apps/Spark Catcher Studio.exe', start_args: ['--truly-background'] });
    expect(toml.actions.map((a: { name: string }) => a.name)).toEqual(COMMANDS.map((c) => c.name));
    expect(toml.actions.find((a: { name: string }) => a.name === 'delete_project').effect).toBe('remove');
    expect(toml.notices).toHaveLength(2);
    expect(toml.secret.length).toBeGreaterThanOrEqual(24);
  });

  it('is written only where Truly is installed, and only when it changes', async () => {
    const docs = path.join(dir, 'Documents');
    expect(await writeConnectionFile(docs, 'x = 1\n')).toBeNull();
    await mkdir(path.join(docs, 'Claude', 'Projects', 'Truly'), { recursive: true });
    const file = (await writeConnectionFile(docs, 'x = 1\n'))!;
    expect(await readFile(file, 'utf8')).toBe('x = 1\n');
    const first = (await stat(file)).mtimeMs;
    await new Promise((r) => setTimeout(r, 20));
    await writeConnectionFile(docs, 'x = 1\n');
    expect((await stat(file)).mtimeMs).toBe(first);
  });

  it('makes a secret once and keeps it', async () => {
    const a = await loadOrMakeSecret(path.join(dir, 'settings'));
    expect(a.length).toBeGreaterThanOrEqual(24);
    expect(await loadOrMakeSecret(path.join(dir, 'settings'))).toBe(a);
  });
});
