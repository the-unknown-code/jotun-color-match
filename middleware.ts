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

// Link previews (WhatsApp, Facebook…) see this page, so it carries the same share card as the game.
const og = (o: string) => `<meta property="og:type" content="website"><meta property="og:title" content="Jotun Color Match"><meta property="og:description" content="Tuang, aduk, dan cocokkan 3 warna. Berapa skor Anda?"><meta property="og:image" content="${o}/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">`;
const PUBLIC = new Set(['/og.jpg', '/favicon-32.png', '/apple-touch-icon.png', '/icon-512.png', '/favicon.ico']);

function loginPage(from: string, error: boolean, status = 401, origin = ''): Response {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex">
<title>Jotun Color Match</title>
${og(origin)}
<style>
*{box-sizing:border-box;margin:0}
body{min-height:100dvh;display:grid;place-items:center;padding:24px;background:#f3f2ef;color:#031e45;font:16px/1.4 -apple-system,BlinkMacSystemFont,"Inter","Helvetica Neue",Arial,sans-serif}
form{width:100%;max-width:340px;background:#fff;border:1px solid #e3e1dc;border-radius:20px;padding:28px 24px}
.bar{height:8px;border-radius:4px;background:linear-gradient(#d52b1e 0 50%,#f0ab00 50%);margin-bottom:20px}
h1{font-size:22px;font-weight:800;margin-bottom:4px}
p{color:#6b7385;font-size:16px;margin-bottom:18px}
input,button{font-size:16px}
.pw{position:relative}
input{width:100%;height:48px;border:1px solid #cfd3db;border-radius:12px;padding:0 50px 0 14px;font:inherit;font-size:16px;color:inherit}
.eye{position:absolute;right:4px;top:4px;width:40px;height:40px;margin:0;padding:0;border:0;border-radius:10px;background:none;color:#6b7385;cursor:pointer;display:grid;place-items:center}
.eye:hover{color:#031e45}
.eye svg{width:22px;height:22px}
.eye .off{display:none}.eye[aria-pressed=true] .on{display:none}.eye[aria-pressed=true] .off{display:block}
input:focus{outline:2px solid #031e45;outline-offset:1px;border-color:transparent}
button[type=submit]{width:100%;height:48px;margin-top:12px;border:0;border-radius:99px;background:#031e45;color:#fff;font:inherit;font-weight:700;cursor:pointer}
.err{color:#d52b1e;font-size:16px;margin-top:10px}
</style></head><body>
<form method="post" action="${LOGIN_PATH}">
<div class="bar"></div>
<h1>Color Match</h1><p>Enter the password to continue.</p>
<input type="hidden" name="from" value="${esc(from)}">
<div class="pw">
<input type="password" id="pw" name="password" placeholder="Password" autocomplete="current-password" autofocus required aria-label="Password">
<button type="button" class="eye" id="eye" aria-label="Show password" aria-pressed="false">
<svg class="on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
<svg class="off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>
</button>
</div>
${error ? '<div class="err" role="alert">That password isn’t right.</div>' : ''}
<button type="submit">Enter</button>
</form>
<script>
var e=document.getElementById('eye'),i=document.getElementById('pw');
e.addEventListener('click',function(){var show=i.type==='password';i.type=show?'text':'password';e.setAttribute('aria-pressed',show);e.setAttribute('aria-label',show?'Hide password':'Show password');i.focus();});
</script></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

export default async function middleware(req: Request): Promise<Response> {
  const password = process.env.SITE_PASSWORD;
  if (!password) return next();                       // no password configured: public site

  const url = new URL(req.url);
  if (PUBLIC.has(url.pathname)) return next();         // share image and icons stay public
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
    return loginPage(from, true, 401, url.origin);
  }

  if (safeEqual(readCookie(req, COOKIE), token)) return next();
  return loginPage(url.pathname === LOGIN_PATH ? '/' : url.pathname + url.search, false, 401, url.origin);
}
