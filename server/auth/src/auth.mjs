// Comptes de la Librairie : Better Auth, réglé comme Neon Auth (e-mail + mot de passe, code à 6 chiffres,
// jeton JWT renvoyé par /get-session dans l'en-tête set-auth-jwt). Le SDK du front ne change pas.
// Connexion unique (0.15.0) : le dashboard nuagepean est ajouté comme fournisseur OpenID Connect externe
// (plugin Generic OAuth). Les comptes existants y sont reliés par e-mail vérifié : même id, mêmes livres.
import { betterAuth } from 'better-auth';
import { emailOTP, jwt, genericOAuth } from 'better-auth/plugins';
import { sendCode } from './mail.mjs';
import { journal } from './journal.mjs';

export const NUAGE_PROVIDER = 'nuagepean';
export const NUAGE_DISCOVERY = 'https://dashboard.nuagepean.fr/api/auth/.well-known/openid-configuration';
export const NUAGE_APP = 'librairie';

// Contrôle d'une identité venue du dashboard (id_token vérifié ou /oauth2/userinfo) :
// e-mail vérifié obligatoire, et la Librairie doit être dans nuage_apps. Renvoie null si tout va bien.
export function checkNuageProfile(profile = {}) {
  const verified = profile.email_verified === true || profile.email_verified === 'true';
  if (!verified) return { error: 'email_not_verified', errorDescription: "Ton adresse e-mail n'est pas vérifiée sur nuagepean." };
  const apps = Array.isArray(profile.nuage_apps) ? profile.nuage_apps : [];
  if (!apps.includes(NUAGE_APP)) {
    return { error: 'no_librairie_access', errorDescription: "Ton compte nuagepean n'a pas accès à la Librairie, demande à Jules." };
  }
  return null;
}

// oidc : { clientId, clientSecret } du client déclaré dans le dashboard, ou null (connexion unique désactivée).
export function createAuth({ pool, publicUrl, extraOrigins = [], secret, oidc = null, discoveryUrl = NUAGE_DISCOVERY }) {
  const url = new URL(publicUrl);
  const sso = oidc?.clientId && oidc?.clientSecret ? [genericOAuth({
    config: [{
      providerId: NUAGE_PROVIDER,
      name: 'nuagepean',
      discoveryUrl,
      // L'id_token RS256 doit être vérifié avec les clés publiques du dashboard, jamais simplement décodé.
      requireIdTokenVerification: true,
      clientId: oidc.clientId,
      clientSecret: oidc.clientSecret,
      tokenEndpointAuth: { method: 'client_secret_basic' },
      scopes: ['openid', 'profile', 'email'],
      pkce: true,
      // Le nom de la Librairie n'est pas écrasé par celui du dashboard.
      overrideUserInfo: false,
      // Se déconnecter de la Librairie ne déconnecte pas du dashboard.
      disableProviderLogout: true,
    }],
  })] : [];
  return betterAuth({
    appName: 'Librairie',
    secret,
    baseURL: `${url.origin}/auth`,
    basePath: '/auth',
    database: pool,
    trustedOrigins: [url.origin, ...extraOrigins],
    advanced: {
      database: { generateId: 'uuid' },
      useSecureCookies: url.protocol === 'https:',
      // Derrière le tunnel et le relais web : l'adresse du visiteur est dans X-Forwarded-For.
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      autoSignIn: true,
    },
    emailVerification: { autoSignInAfterVerification: true },
    account: {
      // Un compte e-mail/mot de passe existant est rattaché au lieu d'être doublé (même id, mêmes livres).
      // Better Auth exige en plus que l'e-mail soit déjà vérifié dans la Librairie (anti-détournement).
      accountLinking: { enabled: true, trustedProviders: [NUAGE_PROVIDER] },
    },
    user: {
      // Appelé à chaque connexion, création ou liaison via un fournisseur externe (pas pour le mot de passe).
      validateUserInfo: ({ source }) => {
        if (source?.method !== 'oauth' || source.oauth?.providerId !== NUAGE_PROVIDER) return;
        const refused = checkNuageProfile(source.oauth.profile);
        if (refused) {
          journal('warn', 'sso_refus', `Connexion via nuagepean refusée (${refused.error})`,
            { user_email: source.oauth.profile?.email, details: { motif: refused.error } });
        }
        return refused ?? undefined;
      },
    },
    // Journal du dashboard (D-librairie-6) : inscriptions et suppressions de comptes.
    databaseHooks: {
      user: {
        create: { after: async (u) => { journal('info', 'inscription', `Nouveau compte : ${u.name || u.email}`, { user_email: u.email }); } },
        delete: { after: async (u) => { journal('info', 'suppression_compte', `Compte supprimé : ${u.name || u.email}`, { user_email: u.email }); } },
      },
    },
    // Erreurs du service de comptes : dans les logs comme avant, et au journal du dashboard.
    logger: {
      level: 'warn',
      log: (level, message, ...args) => {
        (level === 'error' ? console.error : console.warn)(`[better-auth] ${message}`, ...args);
        if (level === 'error') journal('error', 'erreur', `Service de comptes : ${String(message).slice(0, 300)}`);
      },
    },
    plugins: [
      ...sso,
      emailOTP({
        otpLength: 6,
        expiresIn: 15 * 60,
        sendVerificationOnSignUp: true,
        overrideDefaultEmailVerification: true,
        sendVerificationOTP: ({ email, otp, type }) => sendCode(email, otp, type),
      }),
      jwt({
        // RS256 : lu par PostgREST (clé publique en JWKS).
        jwks: { keyPairConfig: { alg: 'RS256', modulusLength: 2048 } },
        jwt: {
          issuer: url.origin,
          audience: url.origin,
          expirationTime: '15m',
          // PostgREST prend le rôle dans « role » ; le « sub » (id du compte) est ajouté par Better Auth.
          definePayload: ({ user }) => ({ role: 'authenticated', email: user.email, name: user.name }),
        },
      }),
    ],
  });
}
