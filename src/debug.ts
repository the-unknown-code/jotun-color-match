// ?debug — live font-size controls (Tweakpane), saved on this device; "Copy CSS" exports them.
import { Pane } from 'tweakpane';

const PARTS: [string, string, string][] = [
  ['card', '.pair b', 'Card: Match this'], ['count', '#count', 'Card: color 1 of 3'], ['step', '#step', 'Hint above paints'], ['paint', '.pot', 'Paint names'],
  ['button', '#bMix', 'Buttons'], ['scoreLabel', '.score span', 'Score: label'], ['score', '#rScore', 'Score: number'], ['scoreWord', '.score em', 'Score: message'],
  ['title', '.frame h1', 'Start: title'], ['intro', '#intro p', 'Start: text'], ['finalLabel', '#final h2', 'Final: label'], ['finalScore', '#fScore', 'Final: number'],
  ['finalWord', '#fWord', 'Final: message'], ['finalRows', '#fRows b', 'Final: color scores'], ['lang', '.lang', 'Language switch'],
];
const KEY = 'jotun-color-match:fonts', root = document.documentElement;

export function debug() {
  let saved: Record<string, number> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* storage unavailable */ }
  const set = (k: string, v: number | null) => { if (v == null) root.style.removeProperty('--fs-' + k); else root.style.setProperty('--fs-' + k, v + 'px'); };
  Object.entries(saved).forEach(([k, v]) => set(k, v));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage unavailable */ } };

  const pane = new Pane({ title: `Font sizes · ${innerWidth}×${innerHeight}` });
  const el = pane.element.parentElement!; el.style.zIndex = '100'; el.style.top = '60px'; el.style.width = '300px';
  const show = pane.addBlade({ view: 'list', label: 'Screen', options: ['intro', 'pour', 'result', 'final'].map((v) => ({ text: v, value: v })), value: document.body.dataset.phase || 'intro' }) as unknown as { on: (e: 'change', f: (e: { value: string }) => void) => void };
  show.on('change', (e) => { document.body.dataset.phase = e.value; });
  const params: Record<string, number> = {};
  for (const [k, sel, label] of PARTS) {
    const node = document.querySelector<HTMLElement>(sel);
    params[k] = saved[k] ?? Math.round(node ? parseFloat(getComputedStyle(node).fontSize) : 16);
    pane.addBinding(params, k, { label, min: 8, max: 220, step: 1 }).on('change', (e) => { saved[k] = e.value; set(k, e.value); save(); dispatchEvent(new Event('resize')); });
  }
  pane.addButton({ title: 'Copy CSS' }).on('click', () => {
    const css = ':root{' + Object.entries(saved).map(([k, v]) => `--fs-${k}:${v}px`).join(';') + '}';
    navigator.clipboard?.writeText(css).catch(() => {}); console.log(css); prompt('Font sizes', css);
  });
  pane.addButton({ title: 'Reset all' }).on('click', () => { saved = {}; save(); location.reload(); });
}
