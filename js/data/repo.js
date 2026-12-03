// Seule porte d'accès aux données pour le reste de l'appli.
import { neon } from './neon-repo.js';

// Traduit n'importe quelle erreur en un code stable que l'interface sait afficher.
export function toCode(e) {
  const text = `${e?.code ?? ''} ${e?.message ?? ''} ${e?.status ?? ''}`.toLowerCase();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'network';
  if (e instanceof TypeError || /failed to fetch|networkerror|load failed|network request/.test(text)) return 'network';
  if (/already_exists|already exists|already registered|user_already|email.*(taken|in use)/.test(text)) return 'email_taken';
  if (/expired/.test(text)) return 'code_expired';
  if (/too_many|too many|rate.?limit|429/.test(text)) return 'too_many';
  if (/invalid_otp|invalid otp|invalid code|otp.*(invalid|incorrect|wrong)|wrong code/.test(text)) return 'bad_code';
  if (/not_verified|not verified|unverified|email_not_verified/.test(text)) return 'email_not_verified';
  if (/invalid_credentials|invalid_email_or_password|invalid email or password|invalid password/.test(text)) return 'bad_credentials';
  if (/password.*(short|weak|length|least)|too_short/.test(text)) return 'weak_password';
  return 'unknown';
}

async function wrap(fn) {
  try {
    return await fn();
  } catch (e) {
    console.error('[repo]', e);
    const err = new Error(e?.message || 'error');
    err.code = e?.__code || toCode(e);
    throw err;
  }
}

export const repo = {
  signUp: (email, password) => wrap(() => neon.signUp(email, password, email.split('@')[0])),
  signIn: (email, password) => wrap(() => neon.signIn(email, password)),
  verifyEmail: (email, code) => wrap(() => neon.verifyEmail(email, code)),
  resendCode: (email) => wrap(() => neon.sendVerificationCode(email)),
  sendResetCode: (email) => wrap(() => neon.sendResetCode(email)),
  resetPassword: (email, code, password) => wrap(() => neon.resetPassword(email, code, password)),
  signOut: () => wrap(() => neon.signOut()),
  async hasSession() {
    try {
      const s = await neon.getSession();
      return !!(s && (s.session || s.user));
    } catch { return false; }
  },
  // Après chaque connexion : crée la librairie personnelle si besoin, puis la lit.
  async loadPersonalLibrary(defaultName) {
    return wrap(async () => {
      const id = await neon.rpc('ensure_personal_library', { p_name: defaultName });
      if (!id) throw Object.assign(new Error('ensure_personal_library a renvoyé une valeur vide'), { __code: 'unknown' });
      const libs = await neon.selectLibraries();
      return (libs || []).find((l) => l.id === id) || (libs || [])[0] || null;
    });
  },
};
