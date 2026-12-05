import { PIG, mixPaint, dE00, scoreOf, tierOf, TIER_WORD, tipOf, recipeText, makeTarget, type Target, type Mix } from './color';
import { Renderer, SCENE } from './renderer';
import { Sound, Haptics } from './audio';
import emblemUrl from './assets/emblem.png';
import wordUrl from './assets/wordmark.png';
import logoUrl from './assets/logo.png';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const ROUNDS = 3, UNIT_ML = 10, LAUNCH = new Date(2026, 10, 27), KEY = 'jotun-colour-match:v1';
const RMIN = 0.35, RMAX = 1.05, DOLLOP = 0.05; // units/s, units/s, units

interface Round { score: number; dE: number; hex: string; target: string; name: string; amt: number[] }
interface Day { rounds: Round[]; done: boolean }
interface Store {
  settings: { sound: boolean; haptics: boolean; reduced: boolean }; seenHelp: boolean;
  days: Record<string, Day>; practice: { mixes: number; sum: number; perfect: number }; life: { mixes: number; ml: number; perfect: number };
}
const fresh = (): Store => ({ settings: { sound: true, haptics: true, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches }, seenHelp: false, days: {}, practice: { mixes: 0, sum: 0, perfect: 0 }, life: { mixes: 0, ml: 0, perfect: 0 } });
let S: Store;
try { S = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY) || 'null') || {}); } catch { S = fresh(); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage unavailable */ } };
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const puzzleNo = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return Math.round((+d - +LAUNCH) / 864e5) + 1; };
const dayState = (k: string) => (S.days[k] ||= { rounds: [], done: false });
const total = (d: Day) => d.rounds.reduce((s, r) => s + r.score, 0);
const untilMidnight = () => { const n = new Date(), m = new Date(n); m.setHours(24, 0, 0, 0); const s = Math.max(0, Math.floor((+m - +n) / 1000)); return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); };
const fmtMl = (u: number) => { const v = u * UNIT_ML; return (v < 10 && Math.round(v * 10) % 10 ? v.toFixed(1) : Math.round(v)) + ' ml'; };

type Phase = 'pour' | 'mixing' | 'result' | 'done';
const G = { mode: 'daily' as 'daily' | 'practice', key: dayKey(), round: 0, target: null as Target | null, amt: [0, 0, 0, 0, 0], phase: 'pour' as Phase, tipShown: false };
const vol = () => G.amt.reduce((a, b) => a + b, 0);

const sound = new Sound(), hap = new Haptics();
const applySettings = () => { sound.enabled = S.settings.sound; hap.enabled = S.settings.haptics; if (R) R.reduced = S.settings.reduced; };
let R: Renderer | null = null;
try { R = new Renderer($<HTMLCanvasElement>('#cv')); if (!R.ok) throw new Error('no webgl2'); } catch (e) { console.error(e); R = null; $('#nogl').style.display = 'flex'; }
applySettings();
$<HTMLImageElement>('#logo').src = logoUrl;
{ const load = (u: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
  Promise.all([load(emblemUrl), load(wordUrl)]).then(([e, w]) => R?.setBrand(e, w)).catch(() => {}); }

// ── layout: fit the tin into the space the panels leave ──
function layout() {
  if (!R) return;
  const W = innerWidth, H = innerHeight;
  if (W > 820) { const left = 24 + 360 + 10; R.setView(left / 2, 24, W - left, H - 90); }
  else {
    const top = $('#chip').getBoundingClientRect().bottom + 4, bot = $('#bottom').getBoundingClientRect().top + 6;
    R.setView(0, (top + bot) / 2 - H / 2, W, Math.max(120, bot - top));
  }
  placeOverlays();
}
addEventListener('resize', layout);
new ResizeObserver(layout).observe($('#bottom'));

// ── build paints ──
$('#pots').innerHTML = PIG.map((p, i) => `<div class="dsp"><button class="pot" style="--c:${p.ui}" data-i="${i}" aria-label="Pour ${p.name}. Hold to pour, tap for a drop"></button><span class="dn">${p.short}</span><span class="ml" id="ml${i}">0 ml</span></div>`).join('');
const pots = [...document.querySelectorAll<HTMLButtonElement>('.pot')];

function toast(t: string) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout((e as unknown as { _t: number })._t); (e as unknown as { _t: number })._t = window.setTimeout(() => e.classList.remove('on'), 1800); }
function refreshPour() {
  G.amt.forEach((v, i) => ($('#ml' + i).textContent = fmtMl(v)));
  const f = Math.min(100, Math.round((vol() / SCENE.CAP) * 100));
  $('#fillT').textContent = f + '%'; $('#ringC').setAttribute('stroke-dashoffset', String(138.2 * (1 - f / 100)));
  const can = G.phase === 'pour';
  $<HTMLButtonElement>('#bMix').disabled = !can || vol() <= 0;
  $<HTMLButtonElement>('#bFresh').disabled = !can || vol() <= 0;
  pots.forEach((p) => (p.disabled = !can || vol() >= SCENE.CAP - 1e-6));
}
function setChip() {
  const t = G.target!;
  $('#fT').style.background = t.hex; $('#tName').textContent = t.name; $('#tCode').textContent = t.hex;
  $('#tSub').textContent = G.mode === 'daily' ? `Daily #${puzzleNo()} · Color ${Math.min(G.round + 1, ROUNDS)} of ${ROUNDS}` : 'Practice · unlimited colors';
  $('#chip').classList.remove('split');
  $('#chip').style.setProperty('--on', t.lab[0] > 62 ? 'rgba(20,18,16,.65)' : 'rgba(255,255,255,.88)');
}
function chipYours(m: { hex: string; lab: number[] }) {
  $('#fY').style.background = m.hex; $('#chip').classList.add('split');
  $('#chip').style.setProperty('--on2', m.lab[0] > 62 ? 'rgba(20,18,16,.65)' : 'rgba(255,255,255,.88)');
}
function setDots() {
  const el = $('#dots');
  if (G.mode === 'practice') { const pa = S.practice.mixes ? Math.round(S.practice.sum / S.practice.mixes) : 0; el.textContent = S.practice.mixes ? `Practice avg ${pa}%` : ''; return; }
  const ds = dayState(G.key);
  el.innerHTML = 'Colors ' + [0, 1, 2].map((i) => `<b class="${i < ds.rounds.length ? 'done' : i === G.round && G.phase !== 'done' ? 'on' : ''}"></b>`).join('');
}
function showControls() { $('#bottom').classList.remove('result'); $('#sheet').classList.remove('open'); $('#glass').classList.remove('on'); }
function showSheet(html: string) { const s = $('#sheet'); s.innerHTML = html; $('#bottom').classList.add('result'); s.classList.remove('open'); void s.offsetWidth; s.classList.add('open'); requestAnimationFrame(layout); }

function newRound(animateCan = false) {
  const go = () => {
    G.amt = [0, 0, 0, 0, 0]; G.phase = 'pour';
    if (G.mode === 'daily') {
      const ds = dayState(G.key); G.round = ds.rounds.length;
      if (ds.done) { G.target = makeTarget(G.key + ':' + (ROUNDS - 1)); G.phase = 'done'; } else G.target = makeTarget(G.key + ':' + G.round);
    } else G.target = makeTarget('practice:' + Math.random());
    R?.clear(); setChip(); setDots(); refreshPour(); showControls();
    if (G.phase === 'done') showDone();
  };
  if (animateCan && R && !S.settings.reduced) { R.freshCan(go); $('#glass').classList.remove('on'); } else go();
}
function setMode(m: 'daily' | 'practice') {
  if (G.phase === 'mixing') return;
  endPour(); G.mode = m;
  $('#tDaily').setAttribute('aria-selected', String(m === 'daily')); $('#tPrac').setAttribute('aria-selected', String(m === 'practice'));
  newRound();
}
$('#tDaily').onclick = () => setMode('daily'); $('#tPrac').onclick = () => setMode('practice');

// ── pouring: hold to pour (the stream thickens), tap for a drop ──
let pour: { i: number; t0: number; last: number; el: HTMLElement; acc: number; long: boolean } | null = null;
function startPour(i: number, el: HTMLElement) {
  if (G.phase !== 'pour' || vol() >= SCENE.CAP || pour) return;
  sound.unlock();
  pour = { i, t0: performance.now(), last: performance.now(), el, acc: 0, long: false }; el.classList.add('on');
}
function stepPour(now: number) {
  if (!pour) return;
  const dt = (now - pour.last) / 1000; pour.last = now;
  const held = (now - pour.t0) / 1000;
  if (held < 0.16) return;
  if (!pour.long) { pour.long = true; sound.pourOn(); R?.pourStart(pour.i); }
  const rate = RMIN + (RMAX - RMIN) * Math.min(1, (held - 0.16) / 1.8);
  sound.pourRate((rate - RMIN) / (RMAX - RMIN)); R?.pourRate(rate);
  const add = Math.min(rate * dt, SCENE.CAP - vol());
  if (add <= 0) { endPour(); return; }
  G.amt[pour.i] += add; R?.pourAdd(add); pour.acc += add;
  if (pour.acc > 0.12) { pour.acc = 0; hap.tap(5); }
  refreshPour();
}
function endPour() {
  if (!pour) return; const p = pour; pour = null; p.el.classList.remove('on');
  if (!p.long) {
    const add = Math.min(DOLLOP, SCENE.CAP - vol());
    if (add > 0) { G.amt[p.i] += add; R?.drop(p.i, add); sound.drop(); hap.tap(10); }
  } else { sound.pourOff(); R?.pourStop(); }
  G.amt[p.i] = Math.round(G.amt[p.i] * 1000) / 1000;
  refreshPour();
  if (!G.tipShown && !p.long) { G.tipShown = true; const t = $('#tip'); t.classList.add('on'); placeOverlays(); setTimeout(() => t.classList.remove('on'), 3200); }
}
(function loop(now: number) { stepPour(now); requestAnimationFrame(loop); })(performance.now());
pots.forEach((el) => {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); startPour(+el.dataset.i!, el); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, () => { if (pour?.el === el) endPour(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startPour(+el.dataset.i!, el); } });
  el.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') endPour(); });
});
addEventListener('keydown', (e) => { const k = '12345'.indexOf(e.key); if (k >= 0 && !e.repeat && !$('#modal').classList.contains('open')) startPour(k, pots[k]); });
addEventListener('keyup', (e) => { if ('12345'.includes(e.key)) endPour(); });
addEventListener('blur', endPour);
$('#bFresh').onclick = () => { if (G.phase !== 'pour' || vol() <= 0) return; sound.click(); G.amt = [0, 0, 0, 0, 0]; refreshPour(); if (R && !S.settings.reduced) R.freshCan(() => R!.clear()); else R?.clear(); };

// ── mix & score ──
$('#bMix').onclick = () => {
  if (G.phase !== 'pour' || vol() <= 0) return;
  endPour(); G.phase = 'mixing'; refreshPour();
  const m = mixPaint(G.amt)!, dur = S.settings.reduced ? 2.2 : 5.6;
  sound.stir(dur * 0.85); hap.tap([6, 60, 6]);
  if (R) R.mix(G.amt, dur, () => finish(m)); else setTimeout(() => finish(m), 300);
};
function finish(m: Mix) {
  const t = G.target!, e = dE00(m.lab, t.lab), score = scoreOf(e), ml = vol() * UNIT_ML;
  const rec: Round = { score, dE: +e.toFixed(2), hex: m.hex, target: t.hex, name: t.name, amt: G.amt.map((v) => Math.round(v * 100) / 100) };
  S.life.mixes++; S.life.ml += ml; if (score === 100) S.life.perfect++;
  if (G.mode === 'daily') { const ds = dayState(G.key); ds.rounds.push(rec); if (ds.rounds.length >= ROUNDS) ds.done = true; }
  else { S.practice.mixes++; S.practice.sum += score; if (score === 100) S.practice.perfect++; }
  save(); G.phase = 'result';
  chipYours(m); $('#tCode').textContent = t.hex + ' · ' + m.hex;
  setDots(); sound.chime(score); hap.tap(score >= 95 ? [10, 50, 10, 50, 20] : [12]);
  // glass card over the paint, with a count-up
  $('#gW').textContent = TIER_WORD[tierOf(score)];
  placeOverlays(); $('#glass').classList.add('on');
  countUp($('#gS'), score);
  const last = G.mode === 'daily' && dayState(G.key).done;
  showSheet(`<div class="row" style="align-items:flex-end"><div><div class="k">Your mix</div><div class="big"><span id="sS">0</span><small>/100</small></div></div>
   <div style="text-align:right"><div class="k">Color difference ΔE ${rec.dE.toFixed(2)}</div><div style="font-weight:600;margin-top:2px">${tipOf(G.amt, t.lab)}</div></div></div>
   <div class="k" style="margin-top:10px">One way to make it: ${recipeText(t.recipe)}</div>
   <button class="btn" id="bNext">${last ? 'See today’s results' : 'Next color'}</button>`);
  countUp($('#sS'), score);
  $('#bNext').onclick = () => { if (last) { G.phase = 'done'; setDots(); showDone(); } else newRound(true); };
}
function countUp(el: HTMLElement, to: number) {
  if (S.settings.reduced) { el.textContent = String(to); return; }
  const t0 = performance.now(), d = 900;
  const f = (n: number) => { const k = Math.min(1, (n - t0) / d); el.textContent = String(Math.round(to * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
function placeOverlays() {
  if (!R) return;
  const r = R.tinRect(), g = $('#glass'), tip = $('#tip');
  g.style.left = r.x + 'px'; g.style.top = r.y + 'px';
  tip.style.left = Math.min(innerWidth - 120, r.x + r.rw * 1.12) + 'px'; tip.style.top = r.y + 'px';
}
const emoji = (s: number) => (s <= 10 ? '💀' : s <= 30 ? '🟥' : s <= 50 ? '🟧' : s <= 70 ? '🟨' : s <= 89 ? '🟩' : '🔥');
const shareText = (ds: Day) => `Jotun Colour Match #${puzzleNo()} ${total(ds)}/300\n` + ds.rounds.map((r) => `${emoji(r.score)} ${r.score}`).join(' ') + `\n${location.origin === 'null' ? '' : location.href.split('#')[0]}`;
let cdTimer = 0;
function showDone() {
  const ds = dayState(G.key), st = stats();
  const lastR = ds.rounds[ROUNDS - 1];
  R?.fillUniform(lastR.amt);
  chipYours({ hex: lastR.hex, lab: [mixPaint(lastR.amt)?.lab[0] ?? 50] });
  showSheet(`<div class="row" style="align-items:flex-end"><div><div class="k">Today · Daily #${puzzleNo()}</div><div class="big">${total(ds)}<small>/300</small></div></div>
   <div style="text-align:right"><div class="k">Streak</div><div class="big" style="font-size:28px">${st.streak}</div></div></div>
   <div class="trio">${ds.rounds.map((r) => `<div><p><i style="background:${r.target}"></i><i style="background:${r.hex}"></i></p><b>${r.score}</b></div>`).join('')}</div>
   <div class="share" id="shTxt"></div>
   <button class="btn" id="bShare">Copy result</button><button class="btn alt" id="bMore">Practice more</button>
   <p class="k" style="text-align:center;margin-top:10px">New colors in <span id="cd">${untilMidnight()}</span></p>`);
  $('#shTxt').textContent = shareText(ds);
  refreshPour();
  clearInterval(cdTimer);
  cdTimer = window.setInterval(() => {
    const c = $('#cd'); if (!c) { clearInterval(cdTimer); return; }
    c.textContent = untilMidnight();
    if (dayKey() !== G.key) { G.key = dayKey(); if (G.mode === 'daily') newRound(); }
  }, 1000);
  $('#bShare').onclick = async () => { try { await navigator.clipboard.writeText(shareText(ds)); toast('Copied to clipboard'); } catch { toast('Couldn’t copy — select the text above'); } };
  $('#bMore').onclick = () => setMode('practice');
}

// ── statistics & modals ──
function stats() {
  const keys = Object.keys(S.days).filter((k) => S.days[k].done).sort();
  const totals = keys.map((k) => total(S.days[k]));
  let streak = 0, best = 0, run = 0, prev: Date | null = null;
  for (const k of keys) { const d = new Date(k + 'T00:00'); run = prev && Math.round((+d - +prev) / 864e5) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  if (prev) { const gap = Math.round((+new Date(dayKey() + 'T00:00') - +prev) / 864e5); streak = gap <= 1 ? run : 0; }
  const dist = [[300, 300], [285, 299], [270, 284], [240, 269], [210, 239], [0, 209]].map(([lo, hi]) => totals.filter((t) => t >= lo && t <= hi).length);
  return { played: keys.length, streak, best, avg: totals.length ? Math.round(totals.reduce((a, b) => a + b) / totals.length) : 0, dist, pb: totals.length ? Math.max(...totals) : 0 };
}
function openModal(html: string) { $('#box').innerHTML = html; $('#modal').classList.add('open'); const x = $('#box .x'); if (x) x.onclick = closeModal; }
function closeModal() { $('#modal').classList.remove('open'); }
$('#modal').addEventListener('click', (e) => { if ((e.target as HTMLElement).id === 'modal') closeModal(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
const head = (t: string) => `<div class="row"><h2>${t}</h2><button class="x" aria-label="Close">✕</button></div>`;
function help() {
  openModal(head('How to brew') + `<ol>
  <li><b>Three colors a day.</b> Everyone gets the same three. Each was mixed from these five paints, so every one can be matched.</li>
  <li><b>Pour.</b> Hold a dispenser to pour; the stream thickens the longer you hold. Tap for a single drop. Black and blue are strong — go gently.</li>
  <li><b>Mix once.</b> Press Mix and watch from above as the paddle stirs everything into one color. There are no retries, so pour with care.</li>
  <li><b>Score.</b> Each color is scored out of 100 for accuracy, so a full day is out of 300.</li></ol>
  <p>Paints mix like real pigment, so blue and yellow make green. Each color is scored by how close it looks to the target to the human eye: 100 means you can’t tell them apart. The ΔE number shows the color difference: lower is closer, under 1 is invisible and under 3 is barely noticeable.</p>
  <button class="btn" id="bGo">Start brewing</button>
  <h3>About Colour Match</h3>
  <p>A daily colour mixing game in your browser. Every day brings three new target colors. Pour red, yellow, blue, white and black paint into the mixing tin, swirl it into one shade and see how close you got. A new puzzle unlocks at midnight your time, and Practice mode lets you mix as many extra colors as you like. No app or account needed. Keys 1–5 pour too.</p>`);
  $('#bGo').onclick = closeModal; S.seenHelp = true; save();
}
function statsModal() {
  const s = stats(), labels = ['300', '285–299', '270–284', '240–269', '210–239', '< 210'], mx = Math.max(1, ...s.dist);
  const pa = S.practice.mixes ? Math.round(S.practice.sum / S.practice.mixes) : 0;
  openModal(head('Statistics') + `<div class="grid4"><div><b>${s.played}</b><span>Days played</span></div><div><b>${s.streak}</b><span>Current streak</span></div><div><b>${s.best}</b><span>Best streak</span></div><div><b>${s.avg}</b><span>Avg score /300</span></div></div>
  <div class="k">Daily scores</div><div class="dist">${labels.map((l, i) => `<span>${l}</span><div><i style="width:${8 + (s.dist[i] / mx) * 92}%">${s.dist[i]}</i></div>`).join('')}</div>
  <div class="grid4" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div><b>${s.pb}</b><span>Personal best</span></div><div><b>${S.life.perfect}</b><span>Perfect matches</span></div></div>
  <div class="k">Lifetime</div><div class="grid4"><div><b>${S.life.mixes}</b><span>Mixes</span></div><div><b>${Math.round(S.life.ml)} ml</b><span>Paint brewed</span></div><div><b>${S.practice.mixes}</b><span>Practice mixes</span></div><div><b>${pa}%</b><span>Practice average</span></div></div>
  <p style="text-align:center">New colors in <b id="cd2">${untilMidnight()}</b></p>`);
  const t = window.setInterval(() => { const c = $('#cd2'); if (!c || !$('#modal').classList.contains('open')) { clearInterval(t); return; } c.textContent = untilMidnight(); }, 1000);
}
function settings() {
  const row = (k: keyof Store['settings'], t: string, d: string) => `<div class="set"><div>${t}<small>${d}</small></div><button class="swt" role="switch" data-k="${k}" aria-checked="${!!S.settings[k]}" aria-label="${t} ${d}"></button></div>`;
  openModal(head('Settings') + row('sound', 'Sound', 'Pours, stirring and chimes') + row('haptics', 'Haptics', 'Gentle taps while you pour') + row('reduced', 'Reduced motion', 'Shorter mixing, no bursts') +
    `<button class="btn alt" id="bReset" style="margin-top:16px">Reset statistics</button><p>Your scores and settings stay on this device. No account, no cookies.</p>`);
  document.querySelectorAll<HTMLElement>('.swt').forEach((b) => (b.onclick = () => { const k = b.dataset.k as keyof Store['settings']; S.settings[k] = !S.settings[k]; b.setAttribute('aria-checked', String(S.settings[k])); save(); applySettings(); }));
  $('#bReset').onclick = (e) => {
    const b = e.currentTarget as HTMLElement;
    if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = 'Tap again to reset everything'; return; }
    const st = S.settings; S = fresh(); S.settings = st; S.seenHelp = true; save(); closeModal(); newRound(); toast('Statistics reset');
  };
}
$('#bHelp').onclick = help; $('#bStats').onclick = statsModal; $('#bSet').onclick = settings;

// ── boot ──
if (R) R.onFrame = () => { if ($('#glass').classList.contains('on')) placeOverlays(); };
newRound(); layout();
if (!S.seenHelp) help();
document.addEventListener('visibilitychange', () => { if (document.hidden) endPour(); else if (dayKey() !== G.key && G.phase !== 'mixing') { G.key = dayKey(); if (G.mode === 'daily') newRound(); } });
