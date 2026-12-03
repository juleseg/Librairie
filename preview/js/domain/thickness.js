// Épaisseur d'un livre (D-008) : pages × 0,006 cm ; 2,5 cm si le nombre de pages est inconnu.
// Une épaisseur saisie à la main prime toujours.

export const CM_PER_PAGE = 0.006;
export const DEFAULT_THICKNESS_CM = 2.5;
export const THICKNESS_LIMITS = { min: 0.1, max: 100 };   // la base accepte ]0 ; 100]

const positive = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function estimateThickness(pages) {
  const p = positive(pages);
  return p ? p * CM_PER_PAGE : DEFAULT_THICKNESS_CM;
}

// manual : épaisseur saisie (cm) ou vide ; pages : nombre de pages ou vide.
export function effectiveThickness({ manual = null, pages = null } = {}) {
  return positive(manual) ?? estimateThickness(pages);
}

// Saisie utilisateur (virgule acceptée) → nombre en cm arrondi au centième, ou null si invalide.
export function parseThickness(value) {
  const raw = String(value ?? '').trim().replace(',', '.');
  if (raw === '') return null;
  const n = Math.round(Number(raw) * 100) / 100;
  if (!Number.isFinite(n) || n < THICKNESS_LIMITS.min || n > THICKNESS_LIMITS.max) return null;
  return n;
}

// Affichage : 1 décimale.
export const roundCm = (n) => Math.round(n * 10) / 10;
