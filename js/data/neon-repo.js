// Seul fichier qui connaît Neon (SDK figé dans vendor/neon.js).
import { createClient } from '../../vendor/neon.js';
import { AUTH_URL, DATA_API_URL } from '../config.js';

const client = createClient({ auth: { url: AUTH_URL }, dataApi: { url: DATA_API_URL } });
const auth = client.auth;

// Les méthodes d'auth lèvent une erreur ; les requêtes de données renvoient { data, error }.
// On unifie : tout est une promesse qui renvoie les données ou lève une erreur.
async function run(fn) {
  const res = await fn();
  if (res && typeof res === 'object' && 'error' in res && res.error) throw res.error;
  return res && typeof res === 'object' && 'data' in res ? res.data : res;
}

export const neon = {
  signUp: (email, password, name) => run(() => auth.signUp.email({ email, password, name })),
  signIn: (email, password) => run(() => auth.signIn.email({ email, password })),
  verifyEmail: (email, otp) => run(() => auth.emailOtp.verifyEmail({ email, otp })),
  sendVerificationCode: (email) => run(() => auth.emailOtp.sendVerificationOtp({ email, type: 'email-verification' })),
  sendResetCode: (email) => run(() => auth.emailOtp.sendVerificationOtp({ email, type: 'forget-password' })),
  resetPassword: (email, otp, password) => run(() => auth.emailOtp.resetPassword({ email, otp, password })),
  signOut: () => run(() => auth.signOut()),
  getSession: () => run(() => auth.getSession()),
  rpc: (fn, args) => run(() => client.rpc(fn, args)),
  selectLibraries: () => run(() =>
    client.from('libraries').select('id, name, created_at').order('created_at', { ascending: true })),
};
