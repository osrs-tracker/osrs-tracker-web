export interface AddedRows {
  /** The first added row's place in the table */
  index: number;
  /** What had focus when "Show more" was pressed */
  from: Element | null;
}

/**
 * Focuses the first row "Show more" added, so the keyboard goes on from there instead of after the new rows. Only when
 * focus is still where the press left it: on the button, or on `<body>` once the button is gone. Not scrolled to: the
 * row is where the button was, and a visitor may have scrolled on while the lists loaded.
 */
export function focusAddedRow(host: HTMLElement, { index, from }: AddedRows): void {
  const { activeElement, body } = host.ownerDocument;
  if (activeElement !== from && activeElement !== body) return;
  host.querySelectorAll<HTMLElement>('tbody th a')[index]?.focus({ preventScroll: true });
}
