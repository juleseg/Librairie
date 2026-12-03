const SUPPORTED = ['fr', 'en'];
const KEY = 'lang';
let dict = {};
let lang = 'fr';

function safeGet() { try { return localStorage.getItem(KEY); } catch { return null; } }
function safeSet(v) { try { localStorage.setItem(KEY, v); } catch { /* stockage indisponible */ } }

export function detectLang() {
  const saved = safeGet();
  if (SUPPORTED.includes(saved)) return saved;
  const phone = (navigator.language || 'fr').slice(0, 2).toLowerCase();
  return SUPPORTED.includes(phone) ? phone : 'en';
}

export async function setLang(l, { remember = false } = {}) {
  lang = SUPPORTED.includes(l) ? l : 'en';
  const res = await fetch(`locales/${lang}.json`);
  dict = await res.json();
  document.documentElement.lang = lang;
  if (remember) safeSet(lang);
}

export const getLang = () => lang;

export function t(key, vars = {}) {
  const s = dict[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}
