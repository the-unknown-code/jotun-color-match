// Ranking API (Vercel Function). GET /api/ranking?id=T2&name=Andrea → top 50 + that player's place.
// POST /api/ranking {id, name, score} → keeps the best score for that ID + name.
// Storage: Upstash Redis over its REST API (env from the Vercel Marketplace integration).
// Without those env vars, local dev uses an in-memory store; on Vercel it answers 503.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const RANK = 'cm:rank', TOP = 50;
const ID_RE = /^[A-Za-z0-9]{1,16}$/;

type Row = { id: string; name: string; score: number; rank: number };
type Res = { top: Row[]; me: Row | null };
// One entry per (ID, name) pair: a new game by the same pair updates it only when the score is higher.
const key = (id: string, name: string) => JSON.stringify([id, name]);
const unkey = (k: string) => { const [id, name] = JSON.parse(k) as [string, string]; return { id, name }; };
interface Store { save(k: string, score: number): Promise<void>; top(k: string | null): Promise<Res>; all(): Promise<(Row & { key: string })[]>; remove(k: string): Promise<void>; clear(): Promise<void>; rename(from: string, to: string): Promise<void>; }

function redis(): Store {
  const pipe = async (cmds: (string | number)[][]) => {
    const r = await fetch(`${URL_}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmds) });
    if (!r.ok) throw new Error(`redis ${r.status}`);
    return ((await r.json()) as { result: unknown; error?: string }[]).map((x) => { if (x.error) throw new Error(x.error); return x.result; });
  };
  return {
    async save(k, score) { await pipe([['ZADD', RANK, 'GT', score, k]]); }, // GT: only raise, never lower
    async top(k) {
      const [flat, mr, ms] = (await pipe([['ZREVRANGE', RANK, 0, TOP - 1, 'WITHSCORES'], ['ZREVRANK', RANK, k ?? ''], ['ZSCORE', RANK, k ?? '']])) as [string[], number | null, string | null];
      const top: Row[] = [];
      for (let i = 0; i < flat.length; i += 2) top.push({ ...unkey(flat[i]), score: +flat[i + 1], rank: i / 2 + 1 });
      return { top, me: k && mr !== null && ms !== null ? { ...unkey(k), score: +ms, rank: mr + 1 } : null };
    },
    async all() { const [flat] = (await pipe([['ZREVRANGE', RANK, 0, -1, 'WITHSCORES']])) as [string[]]; const out = []; for (let i = 0; i < flat.length; i += 2) out.push({ ...unkey(flat[i]), key: flat[i], score: +flat[i + 1], rank: i / 2 + 1 }); return out; },
    async remove(k) { await pipe([['ZREM', RANK, k]]); },
    async clear() { await pipe([['DEL', RANK]]); },
    // if the new ID + name already has a score, the higher one is kept
    async rename(from, to) { const [sc] = (await pipe([['ZSCORE', RANK, from]])) as [string | null]; if (sc === null || from === to) return; await pipe([['ZREM', RANK, from], ['ZADD', RANK, 'GT', sc, to]]); },
  };
}
function memory(): Store {
  const g = globalThis as unknown as { __rank?: Map<string, number> };
  const m = (g.__rank ??= new Map());
  const sorted = () => [...m].sort((a, b) => b[1] - a[1]).map(([k, score], i) => ({ ...unkey(k), score, rank: i + 1, k }));
  return {
    async save(k, score) { m.set(k, Math.max(score, m.get(k) ?? -1)); },
    async all() { return sorted().map(({ k, ...r }) => ({ ...r, key: k })); },
    async remove(k) { m.delete(k); },
    async clear() { m.clear(); },
    async rename(from, to) { const sc = m.get(from); if (sc === undefined || from === to) return; m.delete(from); m.set(to, Math.max(sc, m.get(to) ?? -1)); },
    async top(k) { const s = sorted(), strip = ({ k: _, ...r }: Row & { k: string }) => r; const me = s.find((r) => r.k === k); return { top: s.slice(0, TOP).map(strip), me: me ? strip(me) : null }; },
  };
}
const store = (): Store | null => (URL_ && TOKEN ? redis() : process.env.VERCEL ? null : memory());
const cleanName = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/ {2,}/g, ' ') : '');
const okName = (n: string) => n.length <= 30 && !/[^\p{L}\p{M} ]/u.test(n) && (n.match(/\p{L}/gu) || []).length >= 2;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function GET(req: Request) {
  const s = store(); if (!s) return json({ error: 'storage not configured' }, 503);
  const q = new URL(req.url).searchParams, id = (q.get('id') || '').toUpperCase(), name = cleanName(q.get('name'));
  try { return json(await s.top(ID_RE.test(id) && okName(name) ? key(id, name) : null)); } catch (e) { console.error(e); return json({ error: 'storage error' }, 502); }
}

export async function POST(req: Request) {
  const s = store(); if (!s) return json({ error: 'storage not configured' }, 503);
  let b: { id?: unknown; name?: unknown; score?: unknown };
  try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const id = typeof b.id === 'string' ? b.id.toUpperCase() : '';
  const name = cleanName(b.name);
  const score = typeof b.score === 'number' ? Math.round(b.score * 100) / 100 : NaN;
  if (!ID_RE.test(id)) return json({ error: 'bad id' }, 400);
  if (!okName(name)) return json({ error: 'bad name' }, 400);
  if (!(score >= 0 && score <= 100)) return json({ error: 'bad score' }, 400);
  try { await s.save(key(id, name), score); return json({ ok: true }); } catch (e) { console.error(e); return json({ error: 'storage error' }, 502); }
}

// ── admin: list everything, delete one row, or reset. Needs the ADMIN_PASSWORD env var
// (local dev without it: password "admin"). Used by /admin.
const adminOk = (req: Request) => {
  const pw = process.env.ADMIN_PASSWORD || (process.env.VERCEL ? '' : 'admin');
  return !!pw && req.headers.get('x-admin') === pw;
};
export async function PUT(req: Request) {
  if (!adminOk(req)) return json({ error: 'wrong password' }, 401);
  const s = store(); if (!s) return json({ error: 'storage not configured' }, 503);
  let b: { action?: string; key?: string; name?: string } = {};
  try { b = await req.json(); } catch { /* list */ }
  try {
    if (b.action === 'remove' && typeof b.key === 'string') await s.remove(b.key);
    else if (b.action === 'clear') await s.clear();
    else if (b.action === 'rename' && typeof b.key === 'string') {
      const name = cleanName(b.name); if (!okName(name)) return json({ error: 'Name: letters and spaces only, at least 2 letters, max 30' }, 400);
      await s.rename(b.key, key(unkey(b.key).id, name));
    }
    return json({ rows: await s.all() });
  } catch (e) { console.error(e); return json({ error: 'storage error' }, 502); }
}
