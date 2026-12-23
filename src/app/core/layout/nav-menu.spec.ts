import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NavMenu, NavMenuRow, NavMenus } from './nav-menu';

@Component({
  imports: [NavMenuRow],
  template: `<a nav-menu-row label="Margins" sub="Spread after tax" [newUntil]="newUntil()">%</a>`,
})
class Host {
  readonly newUntil = signal<string | undefined>('2026-11-14');
}

describe('NavMenuRow', () => {
  afterEach(() => vi.useRealTimers());

  function render(now: string, newUntil?: string): string {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([]), NavMenus],
    });
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.newUntil.set(newUntil);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  it('shows the New pill before its date', () => {
    expect(render('2026-11-13T23:59:59Z', '2026-11-14')).toContain('New');
  });

  it('hides the pill from midnight UTC on its date', () => {
    expect(render('2026-11-14T00:00:00Z', '2026-11-14')).not.toContain('New');
  });

  it('hides the pill after its date', () => {
    expect(render('2026-12-01T12:00:00Z', '2026-11-14')).not.toContain('New');
  });

  it('shows no pill without a date', () => {
    expect(render('2026-10-25T12:00:00Z')).not.toContain('New');
  });
});

describe('NavMenu', () => {
  afterEach(() => vi.unstubAllGlobals());

  function openMenu(phone: boolean): { navMenus: NavMenus; element: HTMLElement } {
    vi.stubGlobal('matchMedia', () => ({ matches: phone }));
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([]), NavMenus],
    });
    const fixture = TestBed.createComponent(NavMenu);
    fixture.componentRef.setInput('label', 'Game');
    fixture.componentRef.setInput('menuId', 'menu-game');
    const navMenus = TestBed.inject(NavMenus);
    navMenus.open.set('menu-game');
    fixture.detectChanges();
    return { navMenus, element: fixture.nativeElement };
  }

  it.each([
    ['closes the phone sheet', true, null],
    ['leaves the desktop menu open', false, 'menu-game'],
  ])('%s when the page scrolls', (_, phone, open) => {
    const { navMenus } = openMenu(phone);

    window.dispatchEvent(new Event('scroll'));

    expect(navMenus.open()).toBe(open);
  });

  it('moves focus from a row to its tab when a scroll closes the phone sheet', () => {
    const { element } = openMenu(true);
    const row = document.createElement('a');
    row.href = '/';
    element.querySelector('#menu-game')!.append(row);
    row.focus();
    expect(document.activeElement).toBe(row);

    window.dispatchEvent(new Event('scroll'));

    expect(document.activeElement).toBe(element.querySelector('[aria-controls=menu-game]'));
  });
});
