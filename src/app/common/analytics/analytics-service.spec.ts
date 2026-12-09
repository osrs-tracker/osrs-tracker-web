import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsService } from './analytics-service';
import { GTAG_TOKEN } from './gtag-token';

const vitals = vi.hoisted(() => ({ callbacks: {} as Record<string, (metric: unknown) => void> }));

vi.mock('web-vitals/attribution', () => ({
  onCLS: (cb: (metric: unknown) => void) => (vitals.callbacks['CLS'] = cb),
  onINP: (cb: (metric: unknown) => void) => (vitals.callbacks['INP'] = cb),
  onLCP: (cb: (metric: unknown) => void) => (vitals.callbacks['LCP'] = cb),
}));

describe('AnalyticsService', () => {
  function setup(gtag: ReturnType<typeof vi.fn> | null) {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: GTAG_TOKEN, useValue: gtag }],
    });
    const service = TestBed.inject(AnalyticsService);
    const send = vi.spyOn(service as unknown as { send: AnalyticsService['trackEvent'] }, 'send');
    service.setupPageAnalytics();
    return { send };
  }

  afterEach(() => localStorage.clear());

  it('sends a page view after a navigation', async () => {
    const { send } = setup(vi.fn());

    await TestBed.inject(Router).navigateByUrl('/');

    expect(send).toHaveBeenCalledWith('page_view', expect.objectContaining({ page_path: '/' }));
  });

  // The server has no gtag and no `location`: reading `location.href` there threw on every render
  it('does nothing on a navigation without gtag, as on the server', async () => {
    const { send } = setup(null);

    await TestBed.inject(Router).navigateByUrl('/');

    expect(send).not.toHaveBeenCalled();
  });

  it('adds the price world to the events of the price pages, and nothing to the others', () => {
    const { send } = setup(vi.fn());
    const service = TestBed.inject(AnalyticsService);

    service.trackSearch('item', ' Whip ', 3, 'hardcore');
    service.trackOption('item_range', 'week', 'main');
    service.trackSearch('player', 'Zezima');
    service.trackOption('log_view', 'all');

    expect(send).toHaveBeenCalledWith('search', {
      search_term: 'whip',
      search_type: 'item',
      results: 3,
      world: 'hardcore',
    });
    expect(send).toHaveBeenCalledWith('select_option', { control: 'item_range', option: 'week', world: 'main' });
    expect(send).toHaveBeenCalledWith('search', { search_term: 'zezima', search_type: 'player' });
    expect(send).toHaveBeenCalledWith('select_option', { control: 'log_view', option: 'all' });
  });

  describe('web vitals', () => {
    async function setupVitals() {
      // A callback left by an earlier test belongs to a destroyed service
      vitals.callbacks = {};
      const { send } = setup(vi.fn());
      TestBed.inject(AnalyticsService).setupWebVitals();
      await vi.waitFor(() => expect(vitals.callbacks['INP']).toBeDefined());
      return { send };
    }

    it('adds the subparts and the target to INP only, rounded', async () => {
      const { send } = await setupVitals();

      vitals.callbacks['INP']({
        name: 'INP',
        value: 312.4,
        rating: 'needs-improvement',
        attribution: {
          inputDelay: 20.6,
          processingDuration: 250.2,
          presentationDelay: 41.5,
          interactionTarget: 'app-root > button.menu',
        },
      });
      vitals.callbacks['LCP']({ name: 'LCP', value: 1800.4, rating: 'good', attribution: { target: 'img' } });

      expect(send).toHaveBeenCalledWith('web_vitals', {
        metric_name: 'INP',
        metric_value: 312,
        metric_rating: 'needs-improvement',
        input_delay: 21,
        processing_duration: 250,
        presentation_delay: 42,
        interaction_target: 'app-root > button.menu',
      });
      expect(send).toHaveBeenCalledWith('web_vitals', {
        metric_name: 'LCP',
        metric_value: 1800,
        metric_rating: 'good',
      });
    });

    it('leaves the target out when there is none, and cuts a long one at 100 characters', async () => {
      const { send } = await setupVitals();
      const attribution = { inputDelay: 1, processingDuration: 2, presentationDelay: 3 };

      vitals.callbacks['INP']({ name: 'INP', value: 6, rating: 'good', attribution });
      vitals.callbacks['INP']({
        name: 'INP',
        value: 6,
        rating: 'good',
        attribution: { ...attribution, interactionTarget: 'a'.repeat(150) },
      });

      expect(send.mock.calls[0][1]).not.toHaveProperty('interaction_target');
      expect(send.mock.calls[1][1]).toHaveProperty('interaction_target', 'a'.repeat(100));
    });
  });
});
