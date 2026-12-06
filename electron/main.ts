/**
 * Spark Catcher Studio, the PC app.
 *
 * Opened normally, it shows the studio window. Started by Truly with
 * --truly-background, it shows only its icon in the system tray and waits
 * for Truly's commands; clicking the icon opens the studio. Either way the
 * Truly connection runs while the app is open, and the app has an icon in
 * the system tray (Open, Quit). Minimizing or closing the window tucks the
 * app into the tray (both can be switched off in the tray icon's menu).
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import type http from 'node:http';
import { SongStore } from './store';
import { importSongs, type Context } from './truly/commands';
import { connectionToml, DEFAULT_PORT, loadOrMakeSecret, sendNotice, TRULY_PORT, writeConnectionFile } from './truly/connection';
import { startServer } from './truly/server';
import type { StoredRecording } from '../src/song/storage';
import type { Song } from '../src/song/model';

const background = process.argv.includes('--truly-background');
/** Where songs live. SPARK_CATCHER_HOME moves it (used by the automatic tests). */
const dataRoot = process.env.SPARK_CATCHER_HOME || path.join(app.getPath('documents'), 'Spark Catcher');
const port = Number(process.env.SPARK_CATCHER_TRULY_PORT) || DEFAULT_PORT;
/** Truly's own port, for notices (changed only by the automatic tests). */
const trulyPort = Number(process.env.SPARK_CATCHER_NOTICE_PORT) || TRULY_PORT;

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let server: http.Server | null = null;
let quitting = false;
/** Shown once: tells Ian the app is still running in the tray. */
let toldAboutTray = false;

/** Ian's tray choices, kept in the app's own settings folder. */
interface TraySettings {
  minimizeToTray: boolean;
  closeToTray: boolean;
}
const traySettingsFile = () => path.join(app.getPath('userData'), 'tray-settings.json');
let traySettings: TraySettings = { minimizeToTray: true, closeToTray: true };
function loadTraySettings(): void {
  try {
    const saved = JSON.parse(fs.readFileSync(traySettingsFile(), 'utf8')) as Partial<TraySettings>;
    traySettings = { ...traySettings, ...saved };
  } catch {
    // First run, or the file is unreadable: keep the defaults.
  }
}
function saveTraySettings(): void {
  try {
    fs.writeFileSync(traySettingsFile(), JSON.stringify(traySettings, null, 2));
  } catch (e) {
    console.error(`Tray settings not saved: ${e instanceof Error ? e.message : String(e)}`);
  }
}
/** True once Ian has the window open himself: Truly then leaves the app running. */
let iansSession = !background;
const store = new SongStore(dataRoot);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    // Truly starting a second copy in the background changes nothing; Ian opening it shows the window.
    if (!argv.includes('--truly-background')) showWindow();
  });
  app.whenReady().then(start, (e) => {
    dialog.showErrorBox('Spark Catcher Studio', String(e));
    app.exit(1);
  });
}

function asset(name: string): string {
  return path.join(__dirname, name);
}

function createWindow(show: boolean): BrowserWindow {
  const w = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show,
    title: 'Spark Catcher Studio',
    backgroundColor: '#0b0b0d',
    icon: asset('icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: asset('preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Sound plays without a click first (the studio always plays after a click anyway).
      autoplayPolicy: 'no-user-gesture-required',
      // Keep working while hidden, so Truly's voice memos are read in the background.
      backgroundThrottling: false,
    },
  });
  w.webContents.on('did-start-loading', () => resetPageReady());
  w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  if (process.env.SPARK_CATCHER_DEBUG) {
    // Shows what the hidden page does, for the automatic tests.
    w.webContents.on('console-message', (e) => console.log(`[page] ${e.message}`));
    w.webContents.on('did-finish-load', () => console.log('[page] loaded'));
    w.webContents.on('preload-error', (_e, file, error) => console.log(`[page] preload error in ${file}: ${error}`));
    w.webContents.on('render-process-gone', (_e, d) => console.log(`[page] gone: ${d.reason}`));
  }
  // Links to websites open in the normal browser, not inside the studio.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) {
      e.preventDefault();
      if (/^https?:/.test(url)) void shell.openExternal(url);
    }
  });
  w.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    if (background || traySettings.closeToTray) {
      // The window goes away but the app keeps running in the tray.
      hideToTray(w);
    } else {
      void quit();
    }
  });
  // Electron's types don't list the event argument for 'minimize', but Windows sends one.
  (w as unknown as { on(ev: 'minimize', fn: (e: Electron.Event) => void): void }).on('minimize', (e) => {
    if (!traySettings.minimizeToTray || quitting) return;
    e.preventDefault();
    hideToTray(w);
  });
  return w;
}

/** Hides the window; the tray icon brings it back. */
function hideToTray(w: BrowserWindow): void {
  w.hide();
  if (background) iansSession = false;
  if (!toldAboutTray && tray && !background && process.platform === 'win32') {
    toldAboutTray = true;
    try {
      tray.displayBalloon({
        title: 'Spark Catcher Studio is still running',
        content: 'It is in the tray. Click the icon to open it, or right-click it and choose Quit.',
        iconType: 'info',
      });
    } catch {
      // Balloons are only a hint.
    }
  }
}

function showWindow(): void {
  if (!win || win.isDestroyed()) win = createWindow(true);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  iansSession = true;
}

// ---- talking to the page -----------------------------------------------------

const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
ipcMain.on('reply', (_e, id: string, reply: { ok: boolean; result?: unknown; error?: string }) => {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  clearTimeout(p.timer);
  if (reply.ok) p.resolve(reply.result);
  else p.reject(new Error(reply.error));
});

/**
 * The page says when it is ready to answer (its bridge is set up). Until
 * then, requests wait, so none is lost while the page is still starting.
 */
let pageReady: Promise<void>;
let markPageReady: () => void = () => {};
function resetPageReady(): void {
  pageReady = new Promise((resolve) => (markPageReady = resolve));
}
resetPageReady();
ipcMain.on('page-ready', () => markPageReady());

/** Asks the page to do something and waits for its answer. */
function askPage<T>(channel: string, args: unknown[], timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('the studio page did not answer'));
    }, timeoutMs);
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
    void pageReady.then(() => {
      if (!pending.has(id)) return;
      if (!win || win.isDestroyed()) {
        pending.delete(id);
        clearTimeout(timer);
        return reject(new Error('the studio page is not open'));
      }
      win.webContents.send(channel, id, ...args);
    });
  });
}

/** Lets the page save unsaved edits before a song is changed by Truly. */
async function flushPage(): Promise<void> {
  try {
    await askPage('flush', [], 3000);
  } catch {
    // No page or no editor open: nothing unsaved.
  }
}

function tellPage(channel: string, ...args: unknown[]): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

// ---- start -----------------------------------------------------------------

async function start(): Promise<void> {
  await store.init();
  // The studio may use the microphone and MIDI keyboards; nothing else is asked for.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => {
    done(['media', 'midi', 'midiSysex', 'clipboard-sanitized-write'].includes(permission));
  });

  loadTraySettings();
  registerIpc();
  win = createWindow(!background);
  makeTray();

  const secret = process.env.SPARK_CATCHER_TRULY_SECRET || (await loadOrMakeSecret(app.getPath('userData')));
  const context: Context = {
    store,
    beforeChange: () => flushPage(),
    changed: (ids) => tellPage('songs-changed', ids),
    openInStudio: async (id, workspace) => {
      showWindow();
      tellPage('open-song', id, workspace);
      return true;
    },
    decodeAudio: (bytes) => {
      if (process.env.SPARK_CATCHER_DEBUG) console.log(`[app] reading a voice memo (${bytes.byteLength} bytes)`);
      return askPage('decode-audio', [bytes], 120_000);
    },
    notify: (name, message) => void sendNotice(secret, name, message, trulyPort),
    background: (job) => void job(),
  };
  notifySecret = secret;
  try {
    server = await startServer({ port, secret, context, onQuit: (reason) => void trulyAskedToQuit(reason) });
  } catch (e) {
    // Another program uses the port: the studio still works, only Truly can't reach it.
    console.error(`Truly connection not started: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (app.isPackaged && !process.env.SPARK_CATCHER_HOME) {
    const toml = connectionToml({ secret, startPath: process.execPath, port });
    await writeConnectionFile(app.getPath('documents'), toml).catch(() => null);
  }
}

let notifySecret = '';

function makeTray(): void {
  try {
    makeTrayIcon();
  } catch (e) {
    console.error(`No tray icon: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function makeTrayIcon(): void {
  const image = nativeImage.createFromPath(asset('tray.png'));
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
  tray.setToolTip('Spark Catcher Studio');
  updateTrayMenu();
  tray.on('click', () => showWindow());
  tray.on('double-click', () => showWindow());
}

function updateTrayMenu(): void {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Spark Catcher Studio', click: () => showWindow() },
      { label: 'Open the songs folder', click: () => void shell.openPath(store.root) },
      { type: 'separator' },
      {
        label: 'Minimize to tray',
        type: 'checkbox',
        checked: traySettings.minimizeToTray,
        click: (item) => {
          traySettings.minimizeToTray = item.checked;
          saveTraySettings();
        },
      },
      {
        label: 'Closing the window keeps it in the tray',
        type: 'checkbox',
        checked: traySettings.closeToTray,
        click: (item) => {
          traySettings.closeToTray = item.checked;
          saveTraySettings();
        },
      },
      { type: 'separator' },
      { label: 'Quit Spark Catcher Studio', click: () => void quit() },
    ]),
  );
}

async function trulyAskedToQuit(_reason: string): Promise<void> {
  // Truly only closes the app if Ian isn't using it. If Ian opened the app
  // himself, it stays open (even when tucked away in the tray).
  if (!background) return;
  if (iansSession && win && !win.isDestroyed() && win.isVisible()) return;
  await quit();
}

async function quit(): Promise<void> {
  if (quitting) return;
  await flushPage();
  quitting = true;
  server?.close();
  tray?.destroy();
  app.quit();
}

app.on('window-all-closed', () => {
  // The app keeps running in the tray until it is told to quit.
});

// ---- the page's requests -----------------------------------------------------------

function registerIpc(): void {
  ipcMain.handle('songs:list', () => store.list());
  ipcMain.handle('songs:load', (_e, id: string) => store.load(id));
  ipcMain.handle('songs:save', (_e, song: Song) => store.save(song));
  ipcMain.handle('songs:trash', async (_e, id: string) => {
    await store.trash(id);
  });
  ipcMain.handle('trash:list', () => store.listTrash());
  ipcMain.handle('trash:restore', async (_e, id: string) => {
    await store.restore(id);
  });
  ipcMain.handle('recordings:load', (_e, songId: string) => store.loadRecordings(songId));
  ipcMain.handle('recordings:save', async (_e, rec: StoredRecording) => {
    const first = !(await store.hasRecordings(rec.songId));
    await store.saveRecording(rec);
    if (first) {
      const song = await store.load(rec.songId);
      void sendNotice(notifySecret, 'idea_caught', `Ian recorded a new idea in Spark Catcher: "${song?.title ?? 'a song'}".`, trulyPort);
    }
  });
  ipcMain.handle('songs:import', async (_e, text: string) => {
    const { added, skipped } = await importSongs(store, text, { copyIfPresent: false });
    return { added: added.map((s) => s.title), skipped };
  });
  ipcMain.handle('folder:path', () => store.root);
  ipcMain.handle('folder:open', async () => {
    await shell.openPath(store.root);
  });
}
