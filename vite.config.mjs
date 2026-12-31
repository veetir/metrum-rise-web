// SPDX-License-Identifier: GPL-3.0-or-later
import { packs } from './tools/packs.mjs';

// Serve the same groups locally as on the site.
export default {
  plugins: [{
    name: 'city-files',
    configureServer(server) {
      const { index, files, pack } = packs(server.config.root + '/');
      server.middlewares.use((request, response, next) => {
        if (request.url === '/files.json') {
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify(index)); return;
        }
        const key = /^\/assets\/([0-9a-f]+)\.pack$/.exec(request.url)?.[1];
        if (!files.has(key)) return next();
        response.setHeader('content-type', 'application/octet-stream');
        response.setHeader('content-encoding', 'gzip');
        response.setHeader('cache-control', 'max-age=31536000, immutable');
        response.end(pack(key, 1));
      });
    },
  }],
};
