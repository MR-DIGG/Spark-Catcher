import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createSection, DEFAULT_META } from '../song/model';
import { LyricsEditor } from './LyricsEditor';

afterEach(cleanup);

describe('LyricsEditor', () => {
  it('counts syllables per line and puts the words on the notes', () => {
    const section = createSection('verse');
    section.melody = [0, 1, 2, 3].map((i) => ({ tick: i * 480, dur: 480, pitch: 60 + i }));
    const onChangeNotes = vi.fn();
    const onChangeLyrics = vi.fn();
    render(<LyricsEditor section={section} meta={DEFAULT_META} onChangeLyrics={onChangeLyrics} onChangeNotes={onChangeNotes} />);
    fireEvent.change(screen.getByLabelText('Lyrics'), { target: { value: 'Little star\nshine' } });
    expect(screen.getByText('3 syllables')).toBeTruthy();
    expect(screen.getByText('1 syllables')).toBeTruthy();
    fireEvent.click(screen.getByText('Put words on the notes'));
    expect(onChangeLyrics).toHaveBeenCalledWith(['Little star', 'shine']);
    expect(onChangeNotes.mock.calls[0][0].map((n: { syllable?: string }) => n.syllable)).toEqual(['Lit-', 'tle', 'star', 'shine']);
    expect(screen.getByRole('status').textContent).toContain('Every note');
  });
});
