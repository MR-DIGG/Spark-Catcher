/**
 * Gives the studio page its bridge to the PC app (window.sparkDesktop).
 * The page sees only these functions, never Node or the file system.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

function listen<T extends unknown[]>(channel: string, handler: (...args: T) => void): () => void {
  const wrapped = (_e: IpcRendererEvent, ...args: unknown[]) => handler(...(args as T));
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

/** Requests from the app's background part that the page answers. */
function answer<A extends unknown[], R>(channel: string, callback: (...args: A) => Promise<R>): () => void {
  return listen<[string, ...A]>(channel, (requestId, ...args) => {
    callback(...(args as unknown as A)).then(
      (result) => ipcRenderer.send('reply', requestId, { ok: true, result }),
      (e) => ipcRenderer.send('reply', requestId, { ok: false, error: e instanceof Error ? e.message : String(e) }),
    );
  });
}

let flushHandlers: (() => Promise<void>)[] = [];
// Always answered, so the app never waits when no song is open.
answer('flush', async () => {
  await Promise.all(flushHandlers.map((h) => h()));
});

contextBridge.exposeInMainWorld('sparkDesktop', {
  listSongs: () => ipcRenderer.invoke('songs:list'),
  loadSong: (id: string) => ipcRenderer.invoke('songs:load', id),
  saveSong: (song: unknown) => ipcRenderer.invoke('songs:save', song),
  deleteSong: (id: string) => ipcRenderer.invoke('songs:trash', id),
  listTrash: () => ipcRenderer.invoke('trash:list'),
  restoreSong: (id: string) => ipcRenderer.invoke('trash:restore', id),
  loadRecordings: (songId: string) => ipcRenderer.invoke('recordings:load', songId),
  saveRecording: (rec: unknown) => ipcRenderer.invoke('recordings:save', rec),
  importText: (text: string) => ipcRenderer.invoke('songs:import', text),
  dataFolder: () => ipcRenderer.invoke('folder:path'),
  openDataFolder: () => ipcRenderer.invoke('folder:open'),
  onSongsChanged: (cb: (ids: string[]) => void) => listen<[string[]]>('songs-changed', cb),
  onOpenSong: (cb: (id: string, workspace: string | null) => void) => listen<[string, string | null]>('open-song', cb),
  onFlush: (cb: () => Promise<void>) => {
    flushHandlers.push(cb);
    return () => {
      flushHandlers = flushHandlers.filter((h) => h !== cb);
    };
  },
  onDecodeAudio: (cb: (bytes: ArrayBuffer) => Promise<unknown>) => {
    const stop = answer('decode-audio', cb);
    // The page sets this up as it starts: from now on it can answer the app.
    ipcRenderer.send('page-ready');
    return stop;
  },
});
