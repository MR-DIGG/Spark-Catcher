/**
 * Keyboard shortcuts in split view. With two workspaces on screen, only the
 * pane last clicked answers keys such as Space (play) or V (select), so one
 * key press never drives both panes. With one pane, every editor answers.
 */
let owner: HTMLElement | null = null;

/** Sets the pane that gets the keys, or null for "whichever editor is on screen". */
export function setKeyOwner(el: HTMLElement | null): void {
  owner = el;
}

/** True when the editor drawn in `el` should answer the keyboard. */
export function ownsKeys(el: HTMLElement | null): boolean {
  return !owner || !el || owner.contains(el);
}
