// Comptes de la Librairie : Better Auth, réglé comme Neon Auth (e-mail + mot de passe, code à 6 chiffres,
// jeton JWT renvoyé par /get-session dans l'en-tête set-auth-jwt). Le SDK du front ne change pas.
import { betterAuth } from 'better-auth';
import { emailOTP, jwt } from 'better-auth/plugins';
import { sendCode } from './mail.mjs';

export function createAuth({ pool, publicUrl, extraOrigins = [], secret }) {
  const url = new URL(publicUrl);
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
    plugins: [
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
