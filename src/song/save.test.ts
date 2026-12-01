import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFile, SaveError } from './save';

afterEach(() => {
  delete (window as unknown as { claude?: unknown }).claude;
});

function withViewer(save: (r: { filename: string; data: Blob }) => Promise<unknown>) {
  (window as unknown as { claude: unknown }).claude = { use: async (name: string) => (name === 'downloads' ? { save } : null) };
}

describe('saveFile', () => {
  it('hands the file to the Claude viewer when the page runs inside it', async () => {
    const save = vi.fn(async () => ({ status: 'saved' }));
    withViewer(save);
    const blob = new Blob(['{}']);
    await saveFile('song.musicality.json', blob);
    expect(save).toHaveBeenCalledWith({ filename: 'song.musicality.json', data: blob });
  });

  it('is quiet when the user says no, and explains a file type the viewer refuses', async () => {
    withViewer(async () => Promise.reject({ code: 'declined' }));
    await expect(saveFile('a.json', new Blob(['x']))).resolves.toBeUndefined();
    withViewer(async () => Promise.reject({ code: 'rejected_extension' }));
    await expect(saveFile('a.mid', new Blob(['x']))).rejects.toBeInstanceOf(SaveError);
  });

  it('starts an ordinary download in a normal browser tab', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await saveFile('a.json', new Blob(['x']));
    expect(click).toHaveBeenCalled();
  });
});
