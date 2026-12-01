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

    await user.click(screen.getByRole('button', { name: '← All songs' }));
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
    expect(await screen.findByRole('heading', { name: 'Step 1: Get your idea in' })).toBeTruthy();
    // The beat step needs a recording first.
    expect((screen.getByRole('button', { name: '2. Beat' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Skip: I’ll write the notes by hand' }));
    expect(await screen.findByRole('heading', { name: 'Melody: Verse' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next: Key & details →' }));
    expect(await screen.findByRole('heading', { name: 'Step 4: Key and details' })).toBeTruthy();
  });
});
