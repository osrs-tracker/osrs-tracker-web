import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, InjectionToken, Provider } from '@angular/core';
import { tap } from 'rxjs';
import { SSR_TIMEOUT } from './ssr-timeout-interceptor';

/** Unset in the browser, and for a render nobody asked to report on */
const SSR_FAILED_REQUESTS = new InjectionToken<string[] | undefined>('SSR_FAILED_REQUESTS', {
  factory: () => undefined,
});

/** Server only: `list` gives the render's own list, to which its failed requests are added. */
export function provideSsrFailedRequests(list: () => string[] | undefined): Provider {
  return { provide: SSR_FAILED_REQUESTS, useFactory: list };
}

/**
 * Tells the server that a page rendered without some of its data, which its 200 doesn't show. Not for requests with
 * `SSR_TIMEOUT`: the page renders their failure as loading, and the browser fetches them.
 */
export const ssrFailedRequestInterceptor: HttpInterceptorFn = (request, next) => {
  const failedRequests = inject(SSR_FAILED_REQUESTS);
  if (!failedRequests || request.context.get(SSR_TIMEOUT)) return next(request);

  return next(request).pipe(
    tap({
      error: (error: unknown) => {
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        failedRequests.push(`${request.method} ${request.urlWithParams} (${status})`);
      },
    }),
  );
};
