// Couverture d'un livre : image si elle existe, sinon le titre sur un fond de couleur stable.
// Partagé par le Scanner et Mes livres.
import { esc } from './dom.js';

export function colorFor(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return `hsl(${h} 45% 38%)`;
}

// size : '' (fiche, 96 × 144) ou 'small' (liste).
export function cover(b, size = '') {
  const cls = `cover${size ? ` ${size}` : ''}`;
  const fallback = `<div class="${cls} fallback" style="background:${colorFor(b.title)}"><span>${esc(b.title)}</span></div>`;
  if (!b.cover_url) return fallback;
  return `<img class="${cls}" src="${esc(b.cover_url)}" alt="" loading="lazy" data-fallback="${esc(fallback)}">`;
}

// Image de couverture cassée → titre sur fond de couleur.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img?.tagName === 'IMG' && img.dataset.fallback) img.outerHTML = img.dataset.fallback;
}, true);
