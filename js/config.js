// URL publiques uniquement : aucun secret ici (la sécurité est dans la base, par la RLS).
// Deux hébergements possibles, choisis selon l'adresse de la page :
// - GitHub Pages (juleseg.github.io) : comptes et données chez Neon ;
// - serveur TrueNAS (toute autre adresse) : comptes et données sur le même serveur que l'appli (server/).
const NEON = {
  auth: 'https://ep-billowing-heart-bgcy7nhx.neonauth.c-9.eu-central-1.aws.neon.tech/neondb/auth',
  data: 'https://ep-billowing-heart-bgcy7nhx.apirest.c-9.eu-central-1.aws.neon.tech/neondb/rest/v1',
};
// (location absent hors navigateur : tests sous Node)
const loc = typeof location === 'undefined' ? { hostname: '', origin: '' } : location;
export const ON_SERVER = !/\.github\.io$/.test(loc.hostname);
export const AUTH_URL = ON_SERVER ? `${loc.origin}/auth` : NEON.auth;
export const DATA_API_URL = ON_SERVER ? `${loc.origin}/rest/v1` : NEON.data;
// Google Books : clé d'API facultative (vide = sans clé, quota limité). Une clé de navigateur n'est pas un secret.
export const GOOGLE_BOOKS_KEY = '';
