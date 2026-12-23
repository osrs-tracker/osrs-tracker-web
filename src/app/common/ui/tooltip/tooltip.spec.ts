import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Tooltip } from './tooltip';

@Component({
  imports: [Tooltip],
  template: `
    <span tooltip [tooltipTemplate]="tip" tabindex="0">Price</span>
    <ng-template #tip>What it costs now</ng-template>
  `,
})
class Host {}

describe('Tooltip', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  // WCAG 1.4.13: opened by hovering, focus is elsewhere, so the key never reaches the tooltip's own element
  it('closes a hovered tooltip on Escape pressed anywhere', () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(Host);
    TestBed.tick();
    const tooltip = fixture.debugElement.children[0].injector.get(Tooltip);

    fixture.nativeElement.querySelector('span')!.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(300);
    expect(tooltip.isOpen).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    vi.advanceTimersByTime(300);
    expect(tooltip.isOpen).toBe(false);
  });
});
