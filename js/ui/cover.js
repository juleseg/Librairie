// Couverture d'un livre : l'image du catalogue si elle existe, sinon celle d'Open Library par ISBN,
// sinon une couverture dessinée (titre et auteur sur un fond de couleur stable).
import { esc } from './dom.js';

const PAL = ['#2d4a7a', '#8b2e2e', '#1f5f5b', '#6b4c8a', '#a8642a', '#2f3d34', '#9a3f63', '#3a5f8f', '#7a6a2a', '#30303a', '#b5482f', '#4d6b3c', '#5b3a2b', '#1e6e8c'];
export const hash = (s) => { let h = 7; for (const c of String(s ?? '')) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
export const colorFor = (text) => PAL[hash(text) % PAL.length];
const authors = (b) => (b.authors || []).join(', ');

// Couverture dessinée : quatre modèles, choisis selon le livre (toujours le même pour un livre donné).
export function drawnCover(b, size = 'md') {
  const v = hash(authors(b) + b.title) % 4;
  const st = `background:${colorFor(b.title)}`;
  const t = esc(b.title);
  const a = esc(authors(b));
  if (v === 0) return `<div class="cv v0 ${size}" style="${st}"><span class="t">${t}</span><span class="a">${a}</span></div>`;
  if (v === 1) return `<div class="cv v1 ${size}" style="${st}"><div class="band"><div class="a">${a}</div><div class="t">${t}</div></div></div>`;
  if (v === 2) {
    const first = String(b.title).replace(/^(L'|Le |La |Les |Du |De |Au |The |A )/i, '').charAt(0);
    return `<div class="cv v2 ${size}" style="${st}"><span class="big">${esc(first)}</span><span class="t">${t}</span><span class="a">${a}</span></div>`;
  }
  return `<div class="cv v3 ${size}" style="${st}"><div class="fr"><span class="t">${t}</span><span class="a">${a}</span></div></div>`;
}

const olByIsbn = (isbn) => `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;
// Première image à essayer pour ce livre (null : couverture dessinée).
export function coverSrc(b) {
  if (b.cover_url) return b.cover_url;
  if (b.isbn) return olByIsbn(b.isbn);
  return null;
}

// Livres dont aucune image n'a pu être chargée : dessinés directement ensuite.
const broken = new Set();

// size : 'sm' (listes), 'md' (étagère), 'lg' (fiche).
export function cover(b, size = 'md') {
  const src = coverSrc(b);
  if (!src || broken.has(b.id)) return drawnCover(b, size);
  return `<div class="cv ${size}"><img src="${esc(src)}" alt="" loading="lazy" decoding="async" data-cover="${esc(b.id)}"></div>`;
}

// Tranche : le bord gauche de l'image de couverture, assombri, avec le titre.
export function spineStyle(b) {
  const src = coverSrc(b);
  const base = `background-color:${colorFor(b.title)}`;
  if (!src || broken.has(b.id)) return base;
  return `${base};background-image:url('${esc(src)}');background-position:left center;background-size:auto 100%`;
}

// Livres connus de la page (pour redessiner une couverture cassée) : enregistrés par l'interface.
let lookup = () => null;
export const setCoverLookup = (fn) => { lookup = fn; };

// Image qui ne charge pas : on essaie Open Library par ISBN, puis la couverture dessinée.
// Une image minuscule (1 × 1) compte comme absente.
function fail(img) {
  const b = lookup(img.dataset.cover);
  if (!b) { img.remove(); return; }
  const next = b.isbn ? olByIsbn(b.isbn) : null;
  if (next && img.src !== next && b.cover_url) { img.src = next; return; }
  broken.add(b.id);
  const size = ['sm', 'md', 'lg'].find((s) => img.parentElement?.classList.contains(s)) || 'md';
  img.parentElement.outerHTML = drawnCover(b, size);
  document.querySelectorAll(`[data-spine="${CSS.escape(b.id)}"]`).forEach((el) => { el.style.backgroundImage = 'none'; });
}
document.addEventListener('error', (e) => { if (e.target?.dataset?.cover) fail(e.target); }, true);
document.addEventListener('load', (e) => {
  const img = e.target;
  if (img?.dataset?.cover && img.naturalWidth <= 2) fail(img);
}, true);
