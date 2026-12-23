import { HttpContextToken, HttpEvent, HttpHandlerFn, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject, InjectionToken, Provider } from '@angular/core';
import { Observable } from 'rxjs';

/**
 * For third-party calls that can stall: the OSRS Wiki, whose failure the page renders as loading on the server, so the
 * browser fetches it after hydration, and the changelog on GitHub, whose failure renders the error page (a 503, which
 * the page cache doesn't keep).
 */
export const SSR_TIMEOUT = new HttpContextToken<boolean>(() => false);

/** In ms; unset in the browser */
const SSR_REQUEST_TIMEOUT = new InjectionToken<number | undefined>('SSR_REQUEST_TIMEOUT', {
  factory: () => undefined,
});

/** Server only: requests with `SSR_TIMEOUT` fail after `ms`, so a slow third party can't hold up the render. */
export function provideSsrRequestTimeout(ms: number): Provider {
  return { provide: SSR_REQUEST_TIMEOUT, useValue: ms };
}

/**
 * The backend aborts the `fetch` (logged as `aborted`) and fails the request with status 0. Failed responses aren't in
 * the transfer cache, so the browser fetches them again after hydration.
 */
export const ssrTimeoutInterceptor: HttpInterceptorFn = (
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
): Observable<HttpEvent<unknown>> => {
  const ms = inject(SSR_REQUEST_TIMEOUT);
  if (ms === undefined || !request.context.get(SSR_TIMEOUT)) return next(request);

  return next(request.clone({ timeout: ms }));
};
