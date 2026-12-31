// SPDX-License-Identifier: GPL-3.0-or-later
import { packed } from './packed.ts';
/** The web address: everything waits behind one shared password. Files too large for the host are kept packed. */
import { door } from './door.ts';

interface Env { ASSETS: { fetch(request: Request): Promise<Response> }; PASSWORD?: string }
const COOKIE = '__Host-metrum', DAYS = 90;
const utf8 = new TextEncoder();
/** What a browser keeps instead of the password; another password makes it worthless. */
export async function keyOf(password: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8.encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8.encode('metrum-door-1')))].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** Takes as long whatever differs. */
const same = (a: string, b: string): boolean => { let off = a.length ^ b.length; for (let i = 0; i < b.length; i++) off |= a.charCodeAt(i) ^ b.charCodeAt(i); return off === 0; };
const page = (status: number, wrong = false): Response => new Response(door(wrong), { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" } });
const TYPES: Record<string, string> = { wasm: 'application/wasm', json: 'application/json' };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Without a password set nobody comes in.
    if (!env.PASSWORD) return page(503);
    const url = new URL(request.url), key = await keyOf(env.PASSWORD);
    if (url.pathname === '/enter' && request.method === 'POST') {
      if (Number(request.headers.get('content-length') ?? 0) > 2000) return page(400, true);
      const said = await request.formData().then(f => String(f.get('password') ?? ''), () => '');
      if (!same(await keyOf(said), key)) return page(401, true);
      return new Response(null, { status: 303, headers: { location: '/', 'cache-control': 'no-store', 'set-cookie': `${COOKIE}=${key}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax` } });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    const mine = (request.headers.get('cookie') ?? '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) ?? '';
    if (!same(mine, key)) return page(401);

    const compressed = packed.exec(url.pathname); if (compressed) url.pathname += '.gz';
    const found = await env.ASSETS.fetch(new Request(url, { method: request.method, headers: request.headers })), headers = new Headers(found.headers);
    // What is not named after its contents is asked for anew each time: an old picture under new code looks broken.
    headers.set('cache-control', url.pathname.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'private, no-cache'); headers.set('x-robots-tag', 'noindex'); headers.set('x-content-type-options', 'nosniff');
    if (!compressed || !found.ok) return new Response(found.body, { status: found.status, headers });
    headers.set('content-type', TYPES[compressed[1]!] ?? 'application/octet-stream'); headers.set('content-encoding', 'gzip');
    return new Response(found.body, { status: found.status, headers, encodeBody: 'manual' } as ResponseInit);
  },
};
