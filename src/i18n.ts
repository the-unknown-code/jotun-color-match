// Interface text in Bahasa Indonesia (default) and English.
const STR = {
  id: {
    count: 'Warna {0} dari {1}', match: 'Cocokkan ini', yourScore: 'Skor Anda', mix: 'Aduk',
    hold: 'Tahan warna untuk menuang', more: 'Tambah lagi, atau tekan Aduk', full: 'Kaleng penuh. Tekan Aduk',
    mixing: 'Mengaduk warna Anda…', painting: 'Mengecat dinding…', next: 'Warna berikutnya', seeFinal: 'Lihat skor akhir',
    w100: 'Sempurna!', w95: 'Hampir sempurna!', w85: 'Sangat mirip!', w70: 'Mirip!', w45: 'Hampir sampai', w0: 'Belum mirip',
    title: 'Cocokkan<br>3 warna', intro: 'Tuang cat sampai warnanya terlihat sama. Semakin mirip, semakin tinggi skor Anda.', start: 'Mulai',
    final: 'Skor akhir Anda', again: 'Coba lagi', rowAria: 'Warna {0}: target dan warna Anda',
    f95: 'Mata Anda sangat jeli soal warna!', f85: 'Hebat, mata Anda jeli!', f70: 'Bagus sekali!', f45: 'Kerja bagus!', f0: 'Setiap pelukis berawal dari sini!',
    red: 'Merah', yellow: 'Kuning', blue: 'Biru', white: 'Putih', black: 'Hitam', pourAria: 'Tuang {0}. Tahan untuk menuang, ketuk untuk setetes',
    help: 'Bantuan', langAria: 'Bahasa: Indonesia. Ketuk untuk English', empty: 'Kosongkan kaleng dan ulangi warna ini', close: 'Tutup', how: 'Cara bermain', sound: 'Suara', got: 'Mengerti',
    steps: '<li><b>Tahan satu warna</b> untuk menuang. Ketuk untuk setetes.</li><li><b>Buat warna</b> di kaleng terlihat seperti “Cocokkan ini”.</li><li><b>Tekan Aduk</b> untuk melihat skor Anda.</li>',
  },
  en: {
    count: 'Color {0} of {1}', match: 'Match this', yourScore: 'Your score', mix: 'Mix',
    hold: 'Hold a color to pour', more: 'Add more, or press Mix', full: 'The can is full. Press Mix',
    mixing: 'Mixing your color…', painting: 'Painting it on the wall…', next: 'Next color', seeFinal: 'See final score',
    w100: 'Perfect match!', w95: 'Almost perfect!', w85: 'Very close!', w70: 'Close!', w45: 'Getting there', w0: 'Not quite',
    title: 'Match<br>3 colors', intro: 'Pour paint until your color looks the same. The closer you get, the higher your score.', start: 'Start',
    final: 'Your final score', again: 'Try again', rowAria: 'Color {0}: target and yours',
    f95: 'You have a master’s eye for color!', f85: 'Excellent eye for color!', f70: 'Great eye for color!', f45: 'Good work!', f0: 'Every painter starts somewhere!',
    red: 'Red', yellow: 'Yellow', blue: 'Blue', white: 'White', black: 'Black', pourAria: 'Pour {0}. Hold to pour, tap for a drop',
    help: 'Help', langAria: 'Language: English. Tap for Bahasa Indonesia', empty: 'Empty the can and start this color again', close: 'Close', how: 'How to play', sound: 'Sound', got: 'Got it',
    steps: '<li><b>Hold a paint</b> to pour it. Tap for a small drop.</li><li><b>Try to make</b> the color in the can look like “Match this”.</li><li><b>Press Mix</b> to get your score.</li>',
  },
} as const;
export type Lang = keyof typeof STR; export type Key = keyof typeof STR.id;
const KEY = 'jotun-color-match:lang';
let cur: Lang = 'id';
try { const v = localStorage.getItem(KEY); if (v === 'en' || v === 'id') cur = v; } catch { /* storage unavailable */ }
export const lang = () => cur;
export function setLang(l: Lang) { cur = l; try { localStorage.setItem(KEY, l); } catch { /* storage unavailable */ } }
export const T = (k: Key, ...a: (string | number)[]) => STR[cur][k].replace(/\{(\d)\}/g, (_, i) => String(a[+i]));
/** Fixed text in the page: data-i18n sets the content (translations here are trusted markup), data-i18n-aria the label. */
export function applyStatic() {
  document.documentElement.lang = cur;
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((e) => { const v = T(e.dataset.i18n as Key); if (e.innerHTML !== v) e.innerHTML = v; });
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((e) => e.setAttribute('aria-label', T(e.dataset.i18nAria as Key)));
}
