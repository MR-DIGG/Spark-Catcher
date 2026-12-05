import { afterEach, describe, expect, it } from 'vitest';
import { ownsKeys, setKeyOwner } from './keys';

afterEach(() => setKeyOwner(null));

describe('keyboard owner', () => {
  it('lets every editor answer when there is one pane', () => {
    expect(ownsKeys(document.createElement('div'))).toBe(true);
  });

  it('lets only the editor in the chosen pane answer in split view', () => {
    const left = document.createElement('div');
    const right = document.createElement('div');
    const leftEditor = left.appendChild(document.createElement('section'));
    const rightEditor = right.appendChild(document.createElement('section'));
    setKeyOwner(right);
    expect(ownsKeys(rightEditor)).toBe(true);
    expect(ownsKeys(leftEditor)).toBe(false);
  });
});
