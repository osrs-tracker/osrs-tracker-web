import express, { RequestHandler } from 'express';
import { join, relative, sep } from 'node:path';
import { serverConfig } from '../server-config';
import { allowCrossOriginEmbedding, LINK_PREVIEW_IMAGE } from './security';

// The build hashes the names of the bundles it writes to the root (`main-*.js`, `chunk-*.js`, `styles-*.css`), so a
// changed bundle gets a new URL and an old one never changes
const HASHED_FILE = /^\/[^/]+\.(?:js|css)$/;

/**
 * Compression is left to Traefik (`osrs-tracker-web.yaml`).
 */
export function staticFilesMiddleware(): RequestHandler {
  const root = serverConfig.browserDistFolder;
  const options: Parameters<typeof express.static>[1] = {
    cacheControl: false,
    // Its 301 from a folder to `folder/` and `trailingSlashMiddleware`'s back would loop: folders are a 404
    redirect: false,
    setHeaders: (res, path) => {
      const url = '/' + relative(root, path).split(sep).join('/');

      if (serverConfig.noCacheStaticFiles.includes(url)) res.setHeader('Cache-Control', 'no-cache');
      else if (HASHED_FILE.test(url)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else res.setHeader('Cache-Control', 'public, max-age=86400');

      if (LINK_PREVIEW_IMAGE.test(url)) allowCrossOriginEmbedding(res);
    },
  };

  return (
    express
      .Router()
      .use(express.static(root, options))
      // express.static ignores dotfiles and dot-folders, so `.well-known` (security.txt) gets its own root, where its
      // files aren't in one. Other dotfiles stay ignored
      .use('/.well-known', express.static(join(root, '.well-known'), options))
  );
}
