import { en } from './words-en.js';

export const LANGUAGES = [['en', 'English'], ['kk', 'Қазақша'], ['ru', 'Русский']];
// Most visitors read English, so the other two are fetched only when chosen.
const WORDS = { en };
const LOAD = {
  kk: () => import('./words-kk.js').then((m) => m.kk),
  ru: () => import('./words-ru.js').then((m) => m.ru),
};
const known = (code) => code === 'en' || Object.hasOwn(LOAD, code);

export let lang = 'en';
/** Texts of the chosen language. A missing text falls back to English, never to a blank. */
export let t = new Proxy(en, { get: (words, key) => words[key] ?? en[key] });

function use(code) {
  lang = code;
  t = new Proxy(WORDS[code], { get: (words, key) => words[key] ?? en[key] });
}

export async function setLanguage(code) {
  if (!known(code)) return;
  WORDS[code] ??= await LOAD[code]();
  use(code);
  try { localStorage.setItem('sealscore-language', code); } catch { /* this page only */ }
}

// English unless the visitor chose another language on this site before.
try {
  const saved = localStorage.getItem('sealscore-language');
  if (known(saved) && saved !== 'en') { WORDS[saved] = await LOAD[saved](); use(saved); }
} catch { /* no storage or no network: stay in English */ }

/** Names saved in several languages ({ en, ru }) or in one (a string). */
export const pick = (value) => (typeof value === 'string' ? value : value?.[lang] ?? value?.en ?? value?.ru ?? '');

const LOCALE = { en: 'en-GB', ru: 'ru-RU', kk: 'kk-KZ' };
const NUMERIC_KAZAKH_DATE = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false };
export const when = (time) => new Intl.DateTimeFormat(LOCALE[lang], lang === 'kk'
  ? NUMERIC_KAZAKH_DATE : { dateStyle: 'medium', timeStyle: 'short' }).format(time);

/** 57.14 in English, 57,14 in Russian and Kazakh. */
export const points = (n) => n.toLocaleString(LOCALE[lang], { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const errorText = (code) => t.errorTexts[code] ?? t.errorTexts.other;
