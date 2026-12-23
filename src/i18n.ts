// Interface text in Bahasa Indonesia (default) and English.
const STR = {
  id: {
    count: 'Warna {0} dari {1}', match: 'Cocokkan ini', yourScore: 'Skor Anda', mix: 'Aduk',
    hold: 'Tahan warna untuk menuang', more: 'Tambah lagi, atau tekan Aduk', full: 'Kaleng penuh. Tekan Aduk',
    mixing: 'Mengaduk warna Anda…', painting: 'Mengecat dinding…', next: 'Warna berikutnya', seeFinal: 'Lihat skor akhir',
    w100: 'Sempurna!', w95: 'Hampir sempurna!', w85: 'Sangat mirip!', w70: 'Mirip!', w45: 'Hampir sampai', w0: 'Belum mirip',
    title: 'Cocokkan<br>3 warna', intro: 'Tuang cat sampai warnanya terlihat sama. Semakin mirip, semakin tinggi skor Anda.', start: 'Mulai',
    final: 'Skor akhir Anda', again: 'Coba lagi', ranking: 'Peringkat', seeRank: 'Lihat peringkat', rankEmpty: 'Belum ada skor', rankErr: 'Peringkat belum tersedia. Coba lagi nanti.', rankLoad: 'Memuat…', rowAria: 'Warna {0}: target dan warna Anda',
    f95: 'Mata Anda sangat jeli soal warna!', f85: 'Hebat, mata Anda jeli!', f70: 'Bagus sekali!', f45: 'Kerja bagus!', f0: 'Setiap pelukis berawal dari sini!',
    red: 'Merah', yellow: 'Kuning', blue: 'Biru', white: 'Putih', black: 'Hitam', pourAria: 'Tuang {0}. Tahan untuk menuang, ketuk untuk setetes',
    help: 'Bantuan', askName: 'Siapa nama Anda?', namePh: 'Nama Anda', nameErr: 'Tulis nama Anda dulu', nameShort: 'Nama minimal 2 huruf', nameOnly: 'Hanya huruf dan spasi', hello: 'Selamat datang, {0}!', rename: 'Bukan {0}? Ganti nama', finalNamed: 'Skor akhir {0}', h1: 'Tahan untuk menuang', p1: 'Tekan dan tahan satu warna. Ketuk untuk setetes.', h2: 'Samakan warnanya', p2: 'Campur cat sampai warnanya mirip dengan “Cocokkan ini”.', h3: 'Aduk dan lihat skornya', p3: '3 warna. Semakin mirip, semakin tinggi skor Anda.', demo: '87,45%', letsPlay: 'Ayo mulai', langAria: 'Bahasa: Indonesia. Ketuk untuk English', empty: 'Kosongkan kaleng dan ulangi warna ini', close: 'Tutup', how: 'Cara bermain', sound: 'Suara', got: 'Mengerti',
  },
  en: {
    count: 'Color {0} of {1}', match: 'Match this', yourScore: 'Your score', mix: 'Mix',
    hold: 'Hold a color to pour', more: 'Add more, or press Mix', full: 'The can is full. Press Mix',
    mixing: 'Mixing your color…', painting: 'Painting it on the wall…', next: 'Next color', seeFinal: 'See final score',
    w100: 'Perfect match!', w95: 'Almost perfect!', w85: 'Very close!', w70: 'Close!', w45: 'Getting there', w0: 'Not quite',
    title: 'Match<br>3 colors', intro: 'Pour paint until your color looks the same. The closer you get, the higher your score.', start: 'Start',
    final: 'Your final score', again: 'Try again', ranking: 'Ranking', seeRank: 'See ranking', rankEmpty: 'No scores yet', rankErr: 'Ranking isn’t available. Try again later.', rankLoad: 'Loading…', rowAria: 'Color {0}: target and yours',
    f95: 'You have a master’s eye for color!', f85: 'Excellent eye for color!', f70: 'Great eye for color!', f45: 'Good work!', f0: 'Every painter starts somewhere!',
    red: 'Red', yellow: 'Yellow', blue: 'Blue', white: 'White', black: 'Black', pourAria: 'Pour {0}. Hold to pour, tap for a drop',
    help: 'Help', askName: 'What’s your name?', namePh: 'Your name', nameErr: 'Please write your name first', nameShort: 'Your name needs at least 2 letters', nameOnly: 'Letters and spaces only', hello: 'Welcome, {0}!', rename: 'Not {0}? Change name', finalNamed: '{0}’s final score', h1: 'Hold to pour', p1: 'Press and hold a color. Tap for a single drop.', h2: 'Match the color', p2: 'Mix paints until it looks like “Match this”.', h3: 'Mix and see your score', p3: '3 colors. The closer the match, the higher your score.', demo: '87.45%', letsPlay: 'Let’s play', langAria: 'Language: English. Tap for Bahasa Indonesia', empty: 'Empty the can and start this color again', close: 'Close', how: 'How to play', sound: 'Sound', got: 'Got it',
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
  document.querySelectorAll<HTMLInputElement>('[data-i18n-ph]').forEach((e) => (e.placeholder = T(e.dataset.i18nPh as Key)));
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((e) => e.setAttribute('aria-label', T(e.dataset.i18nAria as Key)));
}
