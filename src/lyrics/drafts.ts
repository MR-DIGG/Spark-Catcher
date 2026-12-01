/**
 * Optional AI help with lyrics: asks Claude for a few draft lines that fit
 * the section (syllables, rhyme, topic). It uses the songwriter's own
 * Anthropic API key, which is kept only in this browser (localStorage) and
 * sent only to Anthropic. Nothing here runs unless the songwriter asks.
 */

const KEY_STORAGE = 'musicality.anthropicKey';

export function loadApiKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveApiKey(key: string): void {
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    // Storage blocked (private window): the key works for this visit only.
  }
}

export interface DraftRequest {
  /** What the song or section is about, in the songwriter's words. */
  topic: string;
  sectionName: string;
  /** Lines already written in this section. */
  lines: string[];
  /** Syllables wanted per line (0 = any). */
  syllables: number;
  /** A word the line should rhyme with ('' = any). */
  rhymeWith: string;
  count: number;
}

export function buildDraftPrompt(r: DraftRequest): string {
  const parts = [
    `I'm writing a song and would like ${r.count} different options for the next line of the ${r.sectionName}.`,
    r.topic.trim() ? `The song is about: ${r.topic.trim()}` : '',
    r.lines.some((l) => l.trim())
      ? `The lines so far:\n${r.lines.filter((l) => l.trim()).map((l) => `  ${l.trim()}`).join('\n')}`
      : 'There are no lines yet; this will be the first line.',
    r.syllables > 0 ? `Each line should have exactly ${r.syllables} syllables so it fits the melody.` : '',
    r.rhymeWith.trim() ? `Each line should end with a word that rhymes with "${r.rhymeWith.trim()}".` : '',
    'Keep the language plain and singable, in the same voice as the lines so far.',
    `Reply with only the ${r.count} lines, one per line, with no numbering, quotes or other text.`,
  ];
  return parts.filter(Boolean).join('\n\n');
}

/** The lines from Claude's reply, without numbering, bullets or quotes. */
export function parseDraftLines(text: string, count: number): string[] {
  return text
    .split('\n')
    .map((l) =>
      l
        .trim()
        .replace(/^(\d+[.)]|[-*•])\s*/, '')
        .replace(/^["“'](.*)["”']$/, '$1')
        .trim(),
    )
    .filter((l) => l.length > 0 && l.length < 200)
    .slice(0, count);
}

export class DraftError extends Error {}

/** Asks Claude for draft lines. Throws DraftError with a plain-words message. */
export async function draftLines(apiKey: string, request: DraftRequest): Promise<string[]> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 1024,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{ role: 'user', content: buildDraftPrompt(request) }],
    });
    if (response.stop_reason === 'refusal') throw new DraftError('Claude declined to write these lines. Try a different topic or wording.');
    const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    const lines = parseDraftLines(text, request.count);
    if (lines.length === 0) throw new DraftError('No lines came back. Try again.');
    return lines;
  } catch (e) {
    if (e instanceof DraftError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new DraftError('The API key was not accepted. Check it and try again.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new DraftError('This API key is not allowed to use this model.');
    if (e instanceof Anthropic.RateLimitError) throw new DraftError('Too many requests just now. Wait a minute and try again.');
    if (e instanceof Anthropic.APIConnectionError) throw new DraftError('Could not reach Anthropic. Check the internet connection.');
    if (e instanceof Anthropic.APIError) throw new DraftError(`Anthropic returned an error: ${e.message}`);
    throw e;
  }
}
