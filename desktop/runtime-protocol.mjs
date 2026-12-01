import { request as httpRequest } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DESKTOP_PROXY_HEADER } from '../server/request-guard.js';

export const SCHEME = 'scorecraft';
export const APP_ORIGIN = `${SCHEME}://app`;

// These are the only browser headers used by the app, its asset cache and PDF range reads.
const FORWARDED_HEADERS = [
  'accept-language',
  'content-type',
  'if-match',
  'if-none-match',
  'if-modified-since',
  'range',
  'if-range',
];
const CONNECTION_HEADERS = new Set(['connection', 'keep-alive', 'transfer-encoding']);
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);

export function isAppURL(value) {
  try {
    const url = new URL(value);
    // Node assigns custom schemes an opaque .origin, even when Chromium registers them as standard.
    return url.protocol === `${SCHEME}:` && url.host === 'app' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function isAppBlobURL(value) {
  return value.startsWith('blob:') && isAppURL(value.slice('blob:'.length));
}

export function createProtocolHandler({ port, token }) {
  return async (request) => {
    const origin = request.headers.get('origin');
    if (
      !isAppURL(request.url) ||
      (origin && origin !== APP_ORIGIN) ||
      request.headers.get('sec-fetch-site') === 'cross-site'
    ) {
      return new Response(null, { status: 403 });
    }
    if (!METHODS.has(request.method)) return new Response(null, { status: 405 });
    const { pathname, search } = new URL(request.url);
    const headers = { [DESKTOP_PROXY_HEADER]: token };
    for (const key of FORWARDED_HEADERS) {
      const value = request.headers.get(key);
      if (value !== null) headers[key] = value;
    }

    try {
      return await new Promise((resolve, reject) => {
        const outbound = httpRequest({
          hostname: '127.0.0.1',
          port,
          // Never follow redirects or interpret this path as a new URL or hostname.
          path: pathname + search,
          method: request.method,
          headers,
          signal: request.signal,
        });
        outbound.once('error', reject);
        outbound.once('response', (incoming) => {
          const status = incoming.statusCode;
          const responseHeaders = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (value === undefined || CONNECTION_HEADERS.has(name)) continue;
            for (const entry of Array.isArray(value) ? value : [value]) responseHeaders.append(name, entry);
          }
          if (status >= 300 && status < 400 && status !== 304) {
            incoming.resume();
            resolve(new Response(null, { status: 502 }));
          } else if (request.method === 'HEAD' || status === 204 || status === 205 || status === 304) {
            incoming.resume();
            resolve(new Response(null, { headers: responseHeaders, status }));
          } else {
            resolve(new Response(Readable.toWeb(incoming), { headers: responseHeaders, status }));
          }
        });
        if (request.body) void pipeline(Readable.fromWeb(request.body), outbound).catch(reject);
        else outbound.end();
      });
    } catch {
      return new Response(null, { status: 503 });
    }
  };
}
