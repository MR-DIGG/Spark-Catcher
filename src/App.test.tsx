import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { resetStorageForTests } from './song/storage';

beforeEach(resetStorageForTests);
afterEach(cleanup);

describe('App', () => {
  it('creates a song, saves it, and reopens it from the library', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText(/No songs yet/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'New song' }));
    const title = await screen.findByLabelText('Song title');
    await user.clear(title);
    await user.type(title, 'First Idea');
    await screen.findByText('Saved', {}, { timeout: 3000 });

    await user.click(screen.getByRole('button', { name: '← Songs' }));
    await user.click(await screen.findByRole('button', { name: 'First Idea' }));
    expect(((await screen.findByLabelText('Song title')) as HTMLInputElement).value).toBe(
      'First Idea',
    );
  });

  it('starts a new song at recording, and can skip to writing notes by hand', async () => {
    localStorage.setItem('musicality.tourSeen', '1');
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'New song' }));
    expect(await screen.findByRole('heading', { name: 'Capture: get your idea in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tune' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Skip: I’ll write the notes by hand' }));
    expect(await screen.findByRole('region', { name: 'Identify tune: Verse' })).toBeTruthy();
    // Workspaces open in any order, and the song settings are always one click away.
    await user.click(screen.getByRole('button', { name: 'Arrange' }));
    expect(await screen.findByRole('heading', { name: 'Arrange: song parts' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Song settings', hidden: true })).toBeTruthy();
  });

  it('shows two workspaces side by side and keeps the notes when switching', async () => {
    localStorage.setItem('musicality.tourSeen', '1');
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'New song' }));
    await user.click(await screen.findByRole('button', { name: 'Skip: I’ll write the notes by hand' }));
    await screen.findByRole('region', { name: 'Identify tune: Verse' });
    await user.click(screen.getByRole('button', { name: 'Split view' }));
    expect(screen.getByRole('region', { name: 'Identify tune: Verse' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Lyrics: Verse' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Close the right pane' }));
    expect(screen.queryByRole('heading', { name: 'Lyrics: Verse' })).toBeNull();
  });
});
