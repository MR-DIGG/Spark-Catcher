import { describe, expect, it } from 'vitest';
import { buildDraftPrompt, loadApiKey, parseDraftLines, saveApiKey } from './drafts';

describe('AI line drafts', () => {
  it('asks for lines that fit the syllables, rhyme and topic', () => {
    const p = buildDraftPrompt({
      topic: 'leaving home',
      sectionName: 'Verse',
      lines: ['I packed my bags at night', ''],
      syllables: 6,
      rhymeWith: 'night',
      count: 4,
    });
    expect(p).toContain('4 different options');
    expect(p).toContain('leaving home');
    expect(p).toContain('I packed my bags at night');
    expect(p).toContain('exactly 6 syllables');
    expect(p).toContain('rhymes with "night"');
  });

  it('leaves out the parts the songwriter left empty', () => {
    const p = buildDraftPrompt({ topic: '', sectionName: 'Chorus', lines: [], syllables: 0, rhymeWith: '', count: 3 });
    expect(p).toContain('first line');
    expect(p).not.toContain('syllables so it fits');
    expect(p).not.toContain('rhymes with');
  });

  it('reads the lines out of a reply, removing numbers, bullets and quotes', () => {
    expect(parseDraftLines('1. "Under the light"\n\n2) The road is bright\n- Hold on tight\n• “Into the night”', 5)).toEqual([
      'Under the light',
      'The road is bright',
      'Hold on tight',
      'Into the night',
    ]);
    expect(parseDraftLines('a\nb\nc', 2)).toEqual(['a', 'b']);
  });

  it('keeps the key in this browser only, and can forget it', () => {
    saveApiKey('sk-test');
    expect(loadApiKey()).toBe('sk-test');
    saveApiKey('');
    expect(loadApiKey()).toBe('');
  });
});
