import { PIG, mixPaint, dE00, scoreOf, makeGame, type Target, type Mix } from './color';
import { Renderer, CAP } from './renderer';
import { Sound, Haptics } from './audio';
import { T, lang, setLang, applyStatic, type Key } from './i18n';
import emblemUrl from './assets/emblem.png';
import wordUrl from './assets/wordmark.png';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const ROUNDS = 3, KEY = 'jotun-color-match:sound';
const RMIN = 0.35, RMAX = 1.05, DOLLOP = 0.05; // units/s, units/s, units

type Phase = 'intro' | 'pour' | 'mixing' | 'result' | 'final';
interface Result { score: number; target: string; yours: string }
const G = { total: 0, wait: 'mixing' as Key, phase: 'intro' as Phase, targets: [] as Target[], round: 0, amt: [0, 0, 0, 0, 0], results: [] as Result[], poured: false };
const vol = () => G.amt.reduce((a, b) => a + b, 0);
const pct = (v: number) => (lang() === 'id' ? v.toFixed(2).replace('.', ',') : v.toFixed(2)) + '%';

const sound = new Sound(), hap = new Haptics(), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
try { sound.enabled = localStorage.getItem(KEY) !== 'off'; } catch { /* storage unavailable */ }
let R: Renderer | null = null;
try { R = new Renderer($<HTMLCanvasElement>('#cv')); R.reduced = reduced; } catch (e) { console.error(e); $('#nogl').hidden = false; }
const load = (u: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
Promise.all([load(emblemUrl), load(wordUrl)]).then(([e, w]) => R?.setBrand(e, w)).catch(() => {});

// ── paints ──
const HAND = '<svg class="hand" viewBox="0 0 48 60" aria-hidden="true"><path d="M17 33V8a5 5 0 0 1 10 0v17l13 3.6a6 6 0 0 1 4.300 7l-2.600 13.400A10 10 0 0 1 31.900 57H22.500a10 10 0 0 1-8-4L4.600 39.700a4.600 4.600 0 0 1 6.700-6.200z" fill="#fff" stroke="#031e45" stroke-width="3" stroke-linejoin="round"/></svg>';
const PAINT: Key[] = ['red', 'yellow', 'blue', 'white', 'black'];
$('#pots').innerHTML = PIG.map((p, i) => `<button class="pot" style="--c:${p.ui}" data-i="${i}"><i></i><b data-i18n="${PAINT[i]}"></b></button>`).join('') + HAND;
const pots = [...document.querySelectorAll<HTMLButtonElement>('.pot')], mixBtn = $<HTMLButtonElement>('#bMix'), freshBtn = $<HTMLButtonElement>('#bFresh');

function setPhase(p: Phase) { G.phase = p; document.body.dataset.phase = p; $('#ui').inert = p === 'intro' || p === 'final'; $('#intro').inert = p !== 'intro'; $('#final').inert = p !== 'final'; refresh(); }
const text = (s: string, t: string) => { const e = $(s); if (e.textContent !== t) e.textContent = t; };
function refresh() {
  const v = vol(), can = G.phase === 'pour', full = v >= CAP - 1e-6;
  text('#step', T(full ? 'full' : v > 0 ? 'more' : 'hold'));
  mixBtn.disabled = freshBtn.disabled = !can || v <= 0; pots.forEach((b) => (b.disabled = !can || full));
  document.body.classList.toggle('hint', can && !G.poured);
}
const showCount = () => text('#count', T('count', G.round + 1, ROUNDS));
function newGame() { G.targets = makeGame(); G.results = []; G.round = 0; G.poured = false; startRound(); }
function startRound() {
  const t = G.targets[G.round], c = $('#ct'); G.amt = [0, 0, 0, 0, 0];
  if (G.phase !== 'intro') R?.next(); R?.setTarget(t.lin, G.phase === 'intro');
  // the page takes the target color too, with text that stays readable on it
  document.documentElement.dataset.ink = t.lab[0] > 62 ? 'dark' : 'light'; document.documentElement.style.setProperty('--room', t.hex); document.querySelector('meta[name=theme-color]')?.setAttribute('content', t.hex);
  c.style.background = t.hex; c.style.color = t.lab[0] > 66 ? 'var(--navy)' : '#fff';
  showCount();
  setPhase('pour');
}

// ── pouring: hold to pour (the stream thickens), tap for a drop ──
let pour: { i: number; t0: number; last: number; el: HTMLElement; acc: number; long: boolean } | null = null;
function startPour(i: number, el: HTMLElement) {
  if (G.phase !== 'pour' || vol() >= CAP || pour) return;
  sound.unlock(); const t = performance.now(); pour = { i, t0: t, last: t, el, acc: 0, long: false }; el.classList.add('on'); G.poured = true;
}
function stepPour(now: number) {
  if (!pour) return;
  const dt = Math.max(0, now - pour.last) / 1000, held = (now - pour.t0) / 1000; pour.last = now;
  if (held < 0.16) return;
  if (!pour.long) { pour.long = true; sound.pourOn(); R?.pourStart(pour.i); }
  const rate = RMIN + (RMAX - RMIN) * Math.min(1, (held - 0.16) / 1.8), add = Math.min(rate * dt, CAP - vol());
  sound.pourRate((rate - RMIN) / (RMAX - RMIN)); R?.pourRate(rate);
  if (add <= 0) { endPour(); return; }
  G.amt[pour.i] += add; R?.pourAdd(add); pour.acc += add; if (pour.acc > 0.12) { pour.acc = 0; hap.tap(5); }
  refresh();
}
function endPour() {
  if (!pour) return; const p = pour; pour = null; p.el.classList.remove('on');
  if (!p.long) { const add = Math.min(DOLLOP, CAP - vol()); if (add > 0) { G.amt[p.i] += add; R?.drop(p.i, add); sound.drop(); hap.tap(10); } }
  else { sound.pourOff(); R?.pourStop(); }
  refresh();
}
(function loop(now: number) { stepPour(now); requestAnimationFrame(loop); })(performance.now());
pots.forEach((el) => {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } startPour(+el.dataset.i!, el); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, () => { if (pour?.el === el) endPour(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startPour(+el.dataset.i!, el); } });
  el.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') endPour(); });
});
const modal = $<HTMLDialogElement>('#modal');
addEventListener('keydown', (e) => { const k = '12345'.indexOf(e.key); if (k >= 0 && !e.repeat && !modal.open) startPour(k, pots[k]); });
addEventListener('keyup', (e) => { if ('12345'.includes(e.key)) endPour(); });
addEventListener('blur', endPour);
document.addEventListener('visibilitychange', () => { if (document.hidden) endPour(); });
freshBtn.onclick = () => { if (G.phase !== 'pour' || vol() <= 0) return; endPour(); sound.click(); G.amt = [0, 0, 0, 0, 0]; refresh(); R?.empty(); };

// ── mix, roll onto the wall, score ──
mixBtn.onclick = () => {
  if (G.phase !== 'pour' || vol() <= 0) return;
  endPour(); const m = mixPaint(G.amt)!, dur = reduced ? 1.8 : 4.6; G.wait = 'mixing'; text('#wait', T('mixing')); setPhase('mixing');
  sound.stir(dur * 0.85); hap.tap([6, 60, 6]);
  if (!R) { finish(m); return; }
  R.mix(G.amt, dur, () => { const roll = reduced ? 0.9 : 3.5; G.wait = 'painting'; text('#wait', T('painting')); if (!reduced) setTimeout(() => sound.stir(roll - 1), 900); R!.rollOut(roll, () => finish(m)); });
};
const word = (s: number) => T(s >= 100 ? 'w100' : s >= 95 ? 'w95' : s >= 85 ? 'w85' : s >= 70 ? 'w70' : s >= 45 ? 'w45' : 'w0');
const nextLabel = () => text('#bNext', T(G.round < ROUNDS - 1 ? 'next' : 'seeFinal'));
function finish(m: Mix) {
  const t = G.targets[G.round], score = scoreOf(dE00(m.lab, t.lab));
  G.results.push({ score, target: t.hex, yours: m.hex }); nextLabel(); text('#rWord', '');
  setPhase('result'); reveal('#rScore', score, () => { text('#rWord', word(score)); sound.chime(score); hap.tap(score >= 95 ? [10, 50, 10, 50, 20] : [12]); });
}
/** Count up to the score, then land it with a small pop. */
function reveal(sel: string, to: number, done: () => void) {
  const el = $(sel), end = () => { el.textContent = pct(to); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); done(); };
  if (reduced) { end(); return; }
  const t0 = performance.now(), f = (n: number) => { const k = Math.min(1, Math.max(0, n - t0) / 1500); if (k >= 1) { end(); return; } el.textContent = pct(to * (1 - (1 - k) ** 3)); requestAnimationFrame(f); }; el.textContent = pct(0); requestAnimationFrame(f);
}
$('#bNext').onclick = () => { if (G.phase !== 'result') return; sound.click(); if (G.round < ROUNDS - 1) { G.round++; startRound(); } else showFinal(); };

// ── final score: the average of the three colors ──
const finalWord = (t: number) => T(t >= 95 ? 'f95' : t >= 85 ? 'f85' : t >= 70 ? 'f70' : t >= 45 ? 'f45' : 'f0');
function showFinal() {
  const total = Math.floor(G.results.reduce((a, r) => a + Math.round(r.score * 100), 0) / ROUNDS) / 100;
  $('#fRows').innerHTML = G.results.map((r, i) => `<div><p role="img" aria-label="${T('rowAria', i + 1)}"><i style="background:${r.target}"></i><i style="background:${r.yours}"></i></p><b>${pct(r.score)}</b></div>`).join('');
  text('#fWord', ''); setPhase('final');
  G.total = total; reveal('#fScore', total, () => { text('#fWord', finalWord(total)); sound.chime(total); });
}
$('#bStart').onclick = () => { sound.unlock(); newGame(); };
$('#bAgain').onclick = () => { if (G.phase === 'final') newGame(); };

// ── help ──
const sw = $<HTMLInputElement>('#sSound'); sw.checked = sound.enabled;
sw.onchange = () => { sound.enabled = sw.checked; try { localStorage.setItem(KEY, sw.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } };
$('#bHelp').onclick = () => modal.showModal(); $('#bClose').onclick = $('#bGot').onclick = () => modal.close();
modal.addEventListener('click', (e) => { if (e.target === modal) modal.close(); });
// ── the scene fills exactly the space the text and buttons leave free ──
function measure() {
  const ui = $('#ui'), y = (e: HTMLElement | null): number => (!e || e === ui ? 0 : e.offsetTop + y(e.offsetParent as HTMLElement));   // layout boxes, unaffected by fades
  const top = (s: string) => y($(s)), bot = (s: string) => y($(s)) + $(s).offsetHeight;
  R?.setRegions({ pour: [bot('.pair'), top('#step')], wall: [bot('.score'), top('.res')] });
}
new ResizeObserver(measure).observe($('#ui')); document.fonts?.ready.then(measure);
// ── language: everything visible is re-labelled in place, mid-game too ──
function relabel() {
  applyStatic(); refresh(); text('#wait', T(G.wait));
  pots.forEach((b, i) => b.setAttribute('aria-label', T('pourAria', T(PAINT[i]))));
  if (G.phase !== 'intro') showCount();
  if (G.phase === 'result') { const r = G.results[G.results.length - 1]; nextLabel(); $('#rScore').textContent = pct(r.score); if ($('#rWord').textContent) text('#rWord', word(r.score)); }
  if (G.phase === 'final') { showFinal(); }
  document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang())));
  measure();
}
document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((b) => (b.onclick = () => { setLang(b.dataset.lang as 'id' | 'en'); relabel(); }));
setPhase('intro'); relabel();
requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('boot')));   // no transitions on first paint
