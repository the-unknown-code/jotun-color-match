import { PIG, mixPaint, matchDE, scoreOf, makeGame, type Target, type Mix } from './color';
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
/** Big score: whole number large, decimals and % smaller (numbers only, safe as markup). */
const big = (v: number) => { const [i, d] = v.toFixed(2).split('.'); return `${i}<small>${lang() === 'id' ? ',' : '.'}${d}%</small>`; };
const pct = (v: number) => (lang() === 'id' ? v.toFixed(2).replace('.', ',') : v.toFixed(2)) + '%';

// no pinch zoom: iOS ignores user-scalable=no in the viewport tag, so stop the gestures here (double-tap zoom is off via touch-action)
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
// iOS still zooms on a fast double tap: cancel the second tap's default and replay its click (pots use pointer events)
let lastTouch = 0;
document.addEventListener('touchend', (e) => {
  const t = e.target as HTMLElement, quick = e.timeStamp - lastTouch < 350; lastTouch = e.timeStamp;
  if (!quick || t.closest('input,dialog .steps')) return;
  e.preventDefault(); const b = t.closest<HTMLElement>('button:not(.pot),a,label'); if (b && !(b as HTMLButtonElement).disabled) b.click();
}, { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
const sound = new Sound(), hap = new Haptics(), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
try { sound.enabled = localStorage.getItem(KEY) !== 'off'; } catch { /* storage unavailable */ }
let R: Renderer | null = null;
try { R = new Renderer($<HTMLCanvasElement>('#cv')); R.reduced = reduced; } catch (e) { console.error(e); $('#nogl').hidden = false; }
const load = (u: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
Promise.all([load(emblemUrl), load(wordUrl)]).then(([e, w]) => R?.setBrand(e, w)).catch(() => {});

// ── paints ──
const PAINT: Key[] = ['red', 'yellow', 'blue', 'white', 'black'];
$('#pots').innerHTML = PIG.map((p, i) => `<button class="pot" style="--c:${p.ui}" data-i="${i}"><i></i><b data-i18n="${PAINT[i]}"></b></button>`).join('');
const pots = [...document.querySelectorAll<HTMLButtonElement>('.pot')], mixBtn = $<HTMLButtonElement>('#bMix'), freshBtn = $<HTMLButtonElement>('#bFresh');

function setPhase(p: Phase) { G.phase = p; document.body.dataset.phase = p; $('#ui').inert = p === 'intro' || p === 'final'; $('#intro').inert = p !== 'intro'; $('#final').inert = p !== 'final'; refresh(); }
const text = (s: string, t: string) => { const e = $(s); if (e.textContent !== t) e.textContent = t; };
function refresh() {
  const v = vol(), can = G.phase === 'pour', full = v >= CAP - 1e-6;
  text('#step', T(full ? 'full' : v > 0 ? 'more' : 'hold'));
  mixBtn.disabled = freshBtn.disabled = !can || v <= 0; pots.forEach((b) => (b.disabled = !can || full));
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
  R.mix(G.amt, dur, () => { const roll = reduced ? 1.4 : Renderer.ROLL_TIME; G.wait = 'painting'; text('#wait', T('painting')); if (!reduced) setTimeout(() => sound.stir(roll - 1), 900); R!.rollOut(roll, () => finish(m)); });
};
const word = (s: number) => T(s >= 100 ? 'w100' : s >= 95 ? 'w95' : s >= 85 ? 'w85' : s >= 70 ? 'w70' : s >= 45 ? 'w45' : 'w0');
const nextLabel = () => text('#bNext', T(G.round < ROUNDS - 1 ? 'next' : 'seeFinal'));
function finish(m: Mix) {
  const t = G.targets[G.round], score = scoreOf(matchDE(t.lab, m.lab));
  G.results.push({ score, target: t.hex, yours: m.hex }); nextLabel(); text('#rWord', '');
  setPhase('result'); reveal('#rScore', score, () => { text('#rWord', word(score)); sound.chime(score); hap.tap(score >= 95 ? [10, 50, 10, 50, 20] : [12]); });
}
/** Count up to the score, then land it with a small pop. */
function reveal(sel: string, to: number, done: () => void) {
  const el = $(sel), end = () => { el.innerHTML = big(to); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); done(); };
  if (reduced) { end(); return; }
  const t0 = performance.now(), f = (n: number) => { const k = Math.min(1, Math.max(0, n - t0) / 1500); if (k >= 1) { end(); return; } el.innerHTML = big(to * (1 - (1 - k) ** 3)); requestAnimationFrame(f); }; el.innerHTML = big(0); requestAnimationFrame(f);
}
$('#bNext').onclick = () => { if (G.phase !== 'result') return; sound.click(); if (G.round < ROUNDS - 1) { G.round++; startRound(); } else showFinal(); };

// ── final score: the average of the three colors ──
const finalWord = (t: number) => T(t >= 95 ? 'f95' : t >= 85 ? 'f85' : t >= 70 ? 'f70' : t >= 45 ? 'f45' : 'f0');
function showFinal() {
  text('#fTitle', player ? T('finalNamed', player) : T('final'));
  const total = Math.floor(G.results.reduce((a, r) => a + Math.round(r.score * 100), 0) / ROUNDS) / 100;
  $('#fRows').innerHTML = G.results.map((r, i) => `<div><p role="img" aria-label="${T('rowAria', i + 1)}"><i style="background:${r.target}"></i><i style="background:${r.yours}"></i></p><b>${pct(r.score)}</b></div>`).join('');
  text('#fWord', ''); setPhase('final');
  G.total = total; reveal('#fScore', total, () => { text('#fWord', finalWord(total)); sound.chime(total); });
  submitted = pid && player ? fetch('/api/ranking', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: pid, name: player, score: total }) }).then(() => {}, () => {}) : Promise.resolve();
}

// ── ranking: one row per ID + name, the latest score wins (see api/ranking.ts) ──
const PID = 'jotun-color-match:id', ID_RE = /^[A-Za-z0-9]{1,16}$/;
let pid = 'T0'; try { pid = localStorage.getItem(PID) || 'T0'; } catch { /* storage unavailable */ }
{ const q = new URLSearchParams(location.search).get('id'); if (q && ID_RE.test(q)) { pid = q.toUpperCase(); try { localStorage.setItem(PID, pid); } catch { /* storage unavailable */ } } }
let submitted: Promise<void> = Promise.resolve();
type Row = { id: string; name: string; score: number; rank: number };
const rankDlg = $<HTMLDialogElement>('#rank'), rList = $('#rList');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Names in capitals; the same name at the same table gets a small (1), (2)… in ranking order
const row = (r: Row, me: boolean, dup = 0) => `<li${me ? ' class="me"' : ''}><span>${r.rank}</span><b>${esc(r.name.toUpperCase())}${dup ? `<sup>(${dup})</sup>` : ''}</b><em>${esc(r.id)}</em><strong>${pct(r.score)}</strong></li>`;
async function openRank() {
  rList.innerHTML = `<li class="note">${T('rankLoad')}</li>`; rankDlg.showModal();
  try {
    await submitted;
    const q = new URLSearchParams({ id: pid, name: player });
    const r = await fetch('/api/ranking?' + q); if (!r.ok) throw new Error(String(r.status));
    const { top, me } = (await r.json()) as { top: Row[]; me: Row | null };
    const isMe = (x: Row) => !!me && x.id === me.id && x.name === me.name;
    const all = me && me.rank > top.length ? [...top, me] : top, groups = new Map<string, Row[]>();
    for (const x of all) { const g = `${x.id}|${x.name.toUpperCase()}`; groups.set(g, [...(groups.get(g) || []), x]); }
    const dup = (x: Row) => { const g = groups.get(`${x.id}|${x.name.toUpperCase()}`)!; return g.length > 1 ? g.indexOf(x) + 1 : 0; };
    rList.innerHTML = top.length ? top.map((x) => row(x, isMe(x), dup(x))).join('') + (me && me.rank > top.length ? `<li class="gap">…</li>${row(me, true, dup(me))}` : '') : `<li class="note">${T('rankEmpty')}</li>`;
    rList.querySelector('.me')?.scrollIntoView({ block: 'center' });
  } catch (e) { console.error(e); rList.innerHTML = `<li class="note">${T('rankErr')}</li>`; }
}
document.querySelectorAll<HTMLButtonElement>('.bRank').forEach((b) => (b.onclick = () => { sound.click(); openRank(); }));
$('#bRankX').onclick = () => rankDlg.close();
rankDlg.addEventListener('click', (e) => { if (e.target === rankDlg) rankDlg.close(); });
const SEEN = 'jotun-color-match:seenHelp';
let seen = false; try { seen = localStorage.getItem(SEEN) === '1'; } catch { /* storage unavailable */ }
function openHelp(first: boolean) { const b = $('#bGot'); b.dataset.i18n = first ? 'letsPlay' : 'got'; b.textContent = T(first ? 'letsPlay' : 'got'); modal.showModal(); }
modal.addEventListener('close', () => { seen = true; try { localStorage.setItem(SEEN, '1'); } catch { /* storage unavailable */ } });
// ── player name: asked once on the start page, then used to greet ──
const NAME = 'jotun-color-match:name', nameIn = $<HTMLInputElement>('#name');
let player = ''; try { player = localStorage.getItem(NAME) || ''; } catch { /* storage unavailable */ }
const clean = (v: string) => v.replace(/[^\p{L}\p{M} ]/gu, '').replace(/ {2,}/g, ' ').replace(/^ /, '').slice(0, 30);
let msgT = 0;
function nameMsg(k: Key | '') { const m = $('#nameMsg'); m.textContent = k ? T(k) : ''; clearTimeout(msgT); if (k === 'nameOnly') msgT = window.setTimeout(() => (m.textContent = ''), 2200); }
function showWho() {
  document.documentElement.dataset.who = player ? 'known' : 'ask';
  text('#hello', player ? T('hello', player) : ''); text('#bRename', player ? T('rename', player) : '');
  if (G.phase === 'final') text('#fTitle', player ? T('finalNamed', player) : T('final'));
}
nameIn.addEventListener('input', (e) => {
  if ((e as InputEvent).isComposing) return;
  const v = nameIn.value, c = clean(v);
  if (c !== v) { const at = Math.max(0, (nameIn.selectionStart ?? c.length) - (v.length - c.length)); nameIn.value = c; nameIn.setSelectionRange(at, at); if (/[^\p{L}\p{M} ]/u.test(v)) nameMsg('nameOnly'); }
  else if ([T('nameErr'), T('nameShort')].includes($('#nameMsg').textContent || '')) nameMsg('');
  $('#fWho').classList.remove('bad');
});
$('#fWho').addEventListener('submit', (e) => {
  e.preventDefault(); sound.unlock();
  if (!player) {
    const v = clean(nameIn.value).trim();
    const letters = (v.match(/\p{L}/gu) || []).length;
    if (letters < 2) { const f = $('#fWho'); f.classList.remove('bad'); void f.offsetWidth; f.classList.add('bad'); nameMsg(letters ? 'nameShort' : 'nameErr'); nameIn.focus(); return; }
    player = v; try { localStorage.setItem(NAME, v); } catch { /* storage unavailable */ }
    nameIn.blur(); showWho();
  }
  newGame(); if (!seen) openHelp(true);
});
$('#bRename').onclick = () => { player = ''; try { localStorage.removeItem(NAME); } catch { /* storage unavailable */ } nameIn.value = ''; nameMsg(''); showWho(); nameIn.focus(); };
$('#bAgain').onclick = () => { if (G.phase === 'final') newGame(); };

// ── help ──
const sw = $<HTMLInputElement>('#sSound'); sw.checked = sound.enabled;
sw.onchange = () => { sound.enabled = sw.checked; try { localStorage.setItem(KEY, sw.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } };
$('#bHelp').onclick = () => openHelp(false); $('#bClose').onclick = $('#bGot').onclick = () => modal.close();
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
  applyStatic(); showWho(); refresh(); text('#wait', T(G.wait));
  pots.forEach((b, i) => b.setAttribute('aria-label', T('pourAria', T(PAINT[i]))));
  if (G.phase !== 'intro') showCount();
  if (G.phase === 'result') { const r = G.results[G.results.length - 1]; nextLabel(); $('#rScore').innerHTML = big(r.score); if ($('#rWord').textContent) text('#rWord', word(r.score)); }
  if (G.phase === 'final') { showFinal(); }
  $('#bLang').dataset.on = lang(); $('#bLang').setAttribute('aria-label', T('langAria'));
  measure();
}
$('#bLang').onclick = () => { setLang(lang() === 'id' ? 'en' : 'id'); relabel(); };
if (new URLSearchParams(location.search).has('debug')) import('./debug').then((d) => d.debug());
setPhase('intro'); relabel();
// show the page once the font and logo are ready (at most 1.5 s), so nothing resizes in front of the player
const mark = $<HTMLImageElement>('#intro .mark');
Promise.race([Promise.all([document.fonts?.ready, mark.decode?.().catch(() => {})]), new Promise((r) => setTimeout(r, 1500))])
  .then(() => requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('boot'))));   // no transitions on first paint
