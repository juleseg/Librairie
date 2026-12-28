// URL publiques uniquement : aucun secret ici (la sécurité est dans la base, par la RLS).
// Comptes et données sont sur le même serveur que l'appli (TrueNAS, server/). Neon a été supprimé le
// 28/12/2026 (D-038) ; GitHub Pages renvoie vers https://librairie.nuagepean.fr avant de charger l'appli.
// (location absent hors navigateur : tests sous Node)
const loc = typeof location === 'undefined' ? { hostname: '', origin: '' } : location;
export const ON_SERVER = !/\.github\.io$/.test(loc.hostname);
export const AUTH_URL = `${loc.origin}/auth`;
export const DATA_API_URL = `${loc.origin}/rest/v1`;
// Google Books : clé d'API facultative (vide = sans clé, quota limité). Une clé de navigateur n'est pas un secret.
export const GOOGLE_BOOKS_KEY = '';
