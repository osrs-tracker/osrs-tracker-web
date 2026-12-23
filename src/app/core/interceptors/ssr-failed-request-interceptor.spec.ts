import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideSsrFailedRequests, ssrFailedRequestInterceptor } from './ssr-failed-request-interceptor';
import { SSR_TIMEOUT } from './ssr-timeout-interceptor';

describe('ssrFailedRequestInterceptor', () => {
  let failedRequests: string[];
  let http: HttpClient;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    failedRequests = [];
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([ssrFailedRequestInterceptor])),
        provideHttpClientTesting(),
        provideSsrFailedRequests(() => failedRequests),
      ],
    });
    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  it('reports a failed request, and still fails it', () => {
    const error = vi.fn();
    http.get('/news').subscribe();
    http.get('/players', { params: { limit: 5 } }).subscribe({ error });

    httpTesting.expectOne('/news').flush([]);
    httpTesting.expectOne('/players?limit=5').flush(null, { status: 503, statusText: 'Service Unavailable' });

    expect(failedRequests).toEqual(['GET /players?limit=5 (503)']);
    expect(error).toHaveBeenCalledOnce();
  });

  it('leaves out requests with SSR_TIMEOUT, whose failure renders as loading', () => {
    http.get('/latest', { context: new HttpContext().set(SSR_TIMEOUT, true) }).subscribe({ error: () => undefined });

    httpTesting.expectOne('/latest').error(new ProgressEvent('timeout'));

    expect(failedRequests).toEqual([]);
  });
});
