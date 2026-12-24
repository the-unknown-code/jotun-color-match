// LED ranking: the title forms out of the gold pigment, rises to the top, then the live
// ranking from /api/ranking appears: first place big in the centre, places 2–31 below.
type Row = { id: string; name: string; score: number; rank: number; dup?: number };

const SHOWN = 31, POLL = 3000;
const body = document.body;
const hero = document.querySelector<HTMLElement>('#hero')!;
const list = document.querySelector<HTMLElement>('#list')!;
let scene: { setCalm(v: number): void } | undefined;

const key = (r: Row) => `${r.id}|${r.name}`;
// Names come in letter by letter (after a delay, for the reveal wave)
function spell(el: Element, text: string, delay = 0) {
  el.textContent = '';
  const wrap = el as HTMLElement; wrap.style.setProperty('--d0', `${delay}s`); wrap.setAttribute('aria-label', text);
  [...text].forEach((c, i) => { const s = document.createElement('span'); s.className = 'ch'; s.style.setProperty('--i', String(i)); s.textContent = c; s.setAttribute('aria-hidden', 'true'); wrap.append(s); });
}
// Scores count up, and each digit that changes rolls in
function setScore(el: HTMLElement, v: number) {
  const [i, d] = v.toFixed(2).split('.'), next = `${i},${d}`;
  const prev = el.dataset.v || '';
  el.dataset.v = next;
  el.innerHTML = [...next].map((c, k) => { const html = c === ',' ? ',' : c; const roll = prev[k] !== c ? ' dg' : ''; return k > i.length - 1 ? `<small class="${roll.trim()}">${html}</small>` : `<span class="${roll.trim()}">${html}</span>`; }).join('') + '<small>%</small>';
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function countTo(el: HTMLElement, from: number, to: number, ms = 1400, delay = 0) {
  let t0 = -1, last = -1;
  const step = (now: number) => {
    if (t0 < 0) t0 = now + delay * 1000; // frame clock, not performance.now(): they can differ
    const k = Math.max(0, Math.min(1, (now - t0) / ms)), e = 1 - (1 - k) ** 4;
    const v = Math.round((from + (to - from) * e) * 100) / 100;
    if (v !== last) { setScore(el, v); last = v; }
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ── first place ──
let heroKey = '', heroScore = 0;
function showHero(r: Row | undefined, first: boolean) {
  hero.classList.toggle('on', !!r);
  if (!r) { heroKey = ''; return; }
  const sc = hero.querySelector<HTMLElement>('.sc')!;
  const fill = () => {
    spell(hero.querySelector('.nm')!, r.name.toUpperCase(), first ? 0.5 : 0.1);
    markDup(hero, r);
    hero.querySelector('.id')!.textContent = r.id;
  };
  if (key(r) !== heroKey) {
    const changed = !!heroKey;
    if (changed) { hero.classList.remove('swap'); void hero.offsetWidth; hero.classList.add('swap'); setTimeout(fill, 420); }
    else fill();
    const b = document.createElement('i'); b.className = 'burst'; hero.append(b); setTimeout(() => b.remove(), 1400);
    countTo(sc, first ? 0 : heroScore, r.score, first ? 1800 : 1200);
  } else if (r.score !== heroScore) countTo(sc, heroScore, r.score);
  heroKey = key(r); heroScore = r.score;
}

// ── places 2–31: each player keeps its element and glides to its new place ──
const rows = new Map<string, { el: HTMLElement; score: number; slot: number }>();
function showRows(rs: Row[], first: boolean) {
  const seen = new Set<string>();
  rs.forEach((r, i) => {
    const k = key(r); seen.add(k);
    let item = rows.get(k);
    if (!item) {
      const el = document.createElement('div');
      el.className = 'row in';
      el.innerHTML = '<span class="pl"></span><span class="who"><b class="nm"></b><span class="id"></span></span><strong class="sc num gold"></strong>';
      el.querySelector('.id')!.textContent = r.id;
      // first reveal: a wave down each column; later arrivals come in on their own
      const d = first ? (i % 10) * 0.07 + Math.floor(i / 10) * 0.18 : 0;
      el.style.setProperty('--d', `${d}s`);
      spell(el.querySelector('.nm')!, r.name.toUpperCase(), d + 0.25);
      countTo(el.querySelector<HTMLElement>('.sc')!, 0, r.score, 1300, d + 0.2);
      el.addEventListener('animationend', (e) => { if (e.animationName === 'rowIn') el.classList.remove('in'); });
      list.append(el);
      item = { el, score: r.score, slot: i };
      rows.set(k, item);
    }
    const { el } = item;
    el.style.setProperty('--c', String(Math.floor(i / 10)));
    el.style.setProperty('--r', String(i % 10));
    el.dataset.p = String(r.rank);
    el.querySelector('.pl')!.textContent = String(r.rank);
    markDup(el, r);
    if (item.score !== r.score || (!first && item.slot > i)) {
      countTo(el.querySelector<HTMLElement>('.sc')!, item.score, r.score);
      el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
      if (item.slot > i && !el.classList.contains('in')) {
        const up = document.createElement('span'); up.className = 'rk'; up.textContent = `▲ ${item.slot - i}`;
        el.append(up); setTimeout(() => up.remove(), 2300);
      }
    }
    item.score = r.score; item.slot = i;
  });
  for (const [k, item] of rows) if (!seen.has(k)) { item.el.classList.add('out'); rows.delete(k); setTimeout(() => item.el.remove(), 700); }
}

// small (1), (2) after a repeated name; updated in place, the name itself is not spelled again
function markDup(el: Element, r: Row | undefined) {
  const nm = el.querySelector('.nm'); if (!nm) return;
  let sup = nm.querySelector('sup');
  if (!r?.dup) { sup?.remove(); return; }
  if (!sup) { sup = document.createElement('sup'); sup.className = 'dup'; nm.append(sup); }
  sup.textContent = `(${r.dup})`;
}

let started = false;
async function refresh() {
  try {
    const r = await fetch('/api/ranking', { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    const top = ((await r.json()).top as Row[]).slice(0, SHOWN);
    // Names show in capitals, so "Budi" and "budi" at the same table look alike: number them (1), (2)… in ranking order
    const seen = new Map<string, Row[]>();
    for (const x of top) { const g = `${x.id}|${x.name.toUpperCase()}`; seen.set(g, [...(seen.get(g) || []), x]); }
    for (const g of seen.values()) g.forEach((x, i) => (x.dup = g.length > 1 ? i + 1 : 0));
    const first = !started; started = true;
    body.classList.toggle('none', !top.length);
    showHero(top[0], first);
    showRows(top.slice(1), first);
    markDup(hero, top[0]);
  } catch (e) { console.warn('ranking', e); }
}

async function reveal() {
  await wait(900);
  body.classList.add('up');          // title rises to the top
  scene?.setCalm(0.55);              // the pigment steps back behind the list
  await wait(1100);
  body.classList.add('show');
  await refresh();
  setInterval(() => document.visibilityState === 'visible' && refresh(), POLL);
}

// Gold pigment backdrop (as in the invitation's ?video mode) with the title forming in the middle
import('./scene')
  .then(({ initScene }) => { scene = initScene(document.querySelector('#scene')!, document.querySelector('#title')!, () => { body.classList.add('drawn'); reveal(); }); })
  .catch((e) => { console.warn('Particles unavailable', e); body.classList.add('nogl'); reveal(); });

addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'f') document.documentElement.requestFullscreen?.(); });
