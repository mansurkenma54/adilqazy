import { en } from './words-en.js';
import { kk } from './words-kk.js';
import { ru } from './words-ru.js';

export const LANGUAGES = [['kk', 'Қазақша'], ['ru', 'Русский'], ['en', 'English']];
const WORDS = { en, ru, kk };

function first() {
  try {
    const saved = localStorage.getItem('lang');
    if (WORDS[saved]) return saved;
  } catch { /* no storage */ }
  const browser = (navigator.language ?? 'en').slice(0, 2);
  return WORDS[browser] ? browser : 'en';
}

export let lang = first();
/** Texts of the chosen language. A missing text falls back to English, never to a blank. */
export let t = new Proxy(WORDS[lang], { get: (words, key) => words[key] ?? en[key] });

export function setLanguage(code) {
  if (!WORDS[code]) return;
  lang = code;
  t = new Proxy(WORDS[code], { get: (words, key) => words[key] ?? en[key] });
  try { localStorage.setItem('lang', code); } catch { /* this page only */ }
}

/** Names saved in several languages ({ en, ru }) or in one (a string). */
export const pick = (value) => (typeof value === 'string' ? value : value?.[lang] ?? value?.en ?? value?.ru ?? '');

const LOCALE = { en: 'en-GB', ru: 'ru-RU', kk: 'kk-KZ' };
const NUMERIC_KAZAKH_DATE = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false };
export const when = (time) => new Intl.DateTimeFormat(LOCALE[lang], lang === 'kk'
  ? NUMERIC_KAZAKH_DATE : { dateStyle: 'medium', timeStyle: 'short' }).format(time);

/** 57.14 in English, 57,14 in Russian and Kazakh. */
export const points = (n) => n.toLocaleString(LOCALE[lang], { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const errorText = (code) => t.errorTexts[code] ?? t.errorTexts.other;
