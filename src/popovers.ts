/**
 * Small pop-up panels (tool options, menus) are <details> elements. This
 * closes an open one when the user clicks anywhere else, or picks an item
 * in a menu, the way menus usually behave.
 */
export function closePopoversOnOutsideClick(doc: Document = document): () => void {
  const onDown = (e: Event) => {
    const target = e.target as Node;
    doc.querySelectorAll<HTMLDetailsElement>('details.menu[open], details.tool-pop[open]').forEach((d) => {
      if (!d.contains(target)) d.open = false;
    });
  };
  const onClick = (e: Event) => {
    const el = e.target as HTMLElement;
    const menu = el.closest?.('details.menu[open]') as HTMLDetailsElement | null;
    if (menu && el.closest('button') && menu.querySelector('.pop-panel')?.contains(el)) menu.open = false;
  };
  doc.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('click', onClick);
  return () => {
    doc.removeEventListener('pointerdown', onDown, true);
    doc.removeEventListener('click', onClick);
  };
}
