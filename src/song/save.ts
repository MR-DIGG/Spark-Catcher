/**
 * Saving a file to the user's computer.
 *
 * In a normal browser tab this starts an ordinary download. Inside the Claude
 * app's artifact viewer, pages may not start downloads themselves, so the
 * file is handed to the viewer, which asks the user to confirm.
 */

interface ClaudeDownloads {
  save(request: { filename: string; data: Blob }): Promise<unknown>;
}
interface ClaudeRuntime {
  use(name: string): Promise<unknown>;
}

export class SaveError extends Error {}

export async function saveFile(filename: string, data: Blob): Promise<void> {
  const claude = (window as unknown as { claude?: ClaudeRuntime }).claude;
  if (claude && typeof claude.use === 'function') {
    const downloads = (await claude.use('downloads').catch(() => null)) as ClaudeDownloads | null;
    if (downloads) {
      try {
        await downloads.save({ filename, data });
      } catch (e) {
        const code = (e as { code?: string } | null)?.code;
        if (code === 'declined') return;
        if (code === 'rejected_extension') {
          throw new SaveError('The Claude app cannot save this kind of file. Open the app in a normal browser tab to save it.');
        }
        throw new SaveError('The file could not be saved here.');
      }
      return;
    }
  }
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  // Release the temporary link after the browser has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
