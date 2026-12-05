// Vercel Routing Middleware: password gate for the whole site.
// If the SITE_PASSWORD environment variable is set, every request needs a valid session
// cookie; without one the visitor gets a sign-in page instead of the app. If it is not set,
// the site is public. The cookie holds a SHA-256 digest, never the password itself.
import { next } from '@vercel/functions';

export const config = { matcher: '/:path*' };

const COOKIE = 'cm_auth';
const LOGIN_PATH = '/__login';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

async function digest(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function readCookie(req: Request, name: string): string {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : '';
}
const safePath = (p: string | null) => (p && p.startsWith('/') && !p.startsWith('//') ? p : '/');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function loginPage(from: string, error: boolean, status = 401): Response {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex">
<title>Colour Match · Sign in</title>
<style>
*{box-sizing:border-box;margin:0}
body{min-height:100dvh;display:grid;place-items:center;padding:24px;background:#f3f2ef;color:#031e45;font:16px/1.4 -apple-system,BlinkMacSystemFont,"Inter","Helvetica Neue",Arial,sans-serif}
form{width:100%;max-width:340px;background:#fff;border:1px solid #e3e1dc;border-radius:20px;padding:28px 24px}
.bar{height:8px;border-radius:4px;background:linear-gradient(#d52b1e 0 50%,#f0ab00 50%);margin-bottom:20px}
h1{font-size:22px;font-weight:800;margin-bottom:4px}
p{color:#6b7385;font-size:14px;margin-bottom:18px}
input{width:100%;height:48px;border:1px solid #cfd3db;border-radius:12px;padding:0 14px;font:inherit;color:inherit}
input:focus{outline:2px solid #031e45;outline-offset:1px;border-color:transparent}
button{width:100%;height:48px;margin-top:12px;border:0;border-radius:99px;background:#031e45;color:#fff;font:inherit;font-weight:700;cursor:pointer}
.err{color:#d52b1e;font-size:14px;margin-top:10px}
</style></head><body>
<form method="post" action="${LOGIN_PATH}">
<div class="bar"></div>
<h1>Colour Match</h1><p>Enter the password to continue.</p>
<input type="hidden" name="from" value="${esc(from)}">
<input type="password" name="password" placeholder="Password" autocomplete="current-password" autofocus required aria-label="Password">
${error ? '<div class="err" role="alert">That password isn’t right.</div>' : ''}
<button type="submit">Enter</button>
</form></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

export default async function middleware(req: Request): Promise<Response> {
  const password = process.env.SITE_PASSWORD;
  if (!password) return next();                       // no password configured: public site

  const url = new URL(req.url);
  const token = await digest('colour-match:' + password);

  if (url.pathname === LOGIN_PATH && req.method === 'POST') {
    const form = await req.formData();
    const given = String(form.get('password') || '');
    const from = safePath(String(form.get('from') || '/'));
    if (safeEqual(await digest('colour-match:' + given), token)) {
      return new Response(null, {
        status: 303,
        headers: {
          location: from,
          'set-cookie': `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`,
          'cache-control': 'no-store',
        },
      });
    }
    await new Promise((r) => setTimeout(r, 600));    // slow down guessing
    return loginPage(from, true);
  }

  if (safeEqual(readCookie(req, COOKIE), token)) return next();
  return loginPage(url.pathname === LOGIN_PATH ? '/' : url.pathname + url.search, false);
}
