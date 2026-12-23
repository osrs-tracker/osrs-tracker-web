/** Makes the target focusable by script only, so it isn't a Tab stop, then focuses it */
export function focusFromScript(target: HTMLElement, options?: FocusOptions): void {
  if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus(options);
}
