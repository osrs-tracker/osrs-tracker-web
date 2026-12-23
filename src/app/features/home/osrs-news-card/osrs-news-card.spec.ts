import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OsrsNewsItem } from '@osrs-tracker/models';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OsrsNewsCard from './osrs-news-card';

describe('OsrsNewsCard', () => {
  afterEach(() => vi.unstubAllEnvs());

  it("shows a post's UTC day west of UTC too, as its date is midnight UTC", async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(OsrsNewsCard);
    fixture.componentRef.setInput('osrsNewsItem', {
      title: 'Christmas 2026',
      link: 'https://example.com',
      category: 'Events',
      description: '',
      pubDate: new Date('2026-12-17T00:00:00Z'),
      enclosure: { url: 'https://example.com/image.png' },
    } as OsrsNewsItem);
    await fixture.whenStable();

    const [long, short] = fixture.nativeElement.querySelectorAll('span');
    expect(long.textContent).toBe('17 December 2026');
    expect(short.textContent).toBe('17 Dec · ');
  });
});
