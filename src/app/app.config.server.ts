import { ApplicationConfig, inject, mergeApplicationConfig, REQUEST_CONTEXT } from '@angular/core';
import { provideServerRendering, RenderMode, withRoutes } from '@angular/ssr';
import { serverConfig } from '@server/server-config';
import type { RenderContext } from '@server/utils/auto-generator';
import { appConfig } from './app.config';
import { provideInternalApiBaseUrl } from './core/interceptors/base-url-interceptor';
import { provideSsrFailedRequests } from './core/interceptors/ssr-failed-request-interceptor';
import { provideSsrRequestTimeout } from './core/interceptors/ssr-timeout-interceptor';

const serverAppConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(withRoutes([{ path: '**', renderMode: RenderMode.Server }])),
    serverConfig.API_INTERNAL_URL ? provideInternalApiBaseUrl(serverConfig.API_INTERNAL_URL) : [],
    provideSsrRequestTimeout(serverConfig.ssrRequestTimeout),
    provideSsrFailedRequests(() => (inject(REQUEST_CONTEXT) as RenderContext | null)?.failedRequests),
  ],
};

export const config = mergeApplicationConfig(appConfig, serverAppConfig);
