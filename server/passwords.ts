import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';

export const passwordKeys = ['app_password', 'admin_password', 'management_password'];
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const prefix = 'fc-scrypt-v1$';
export const encoded = (value: string) => value.startsWith(prefix);
function derive(input: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(input, salt, 64, {N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024}, (err, result) => {
      if (err) reject(err); else resolve(result);
    });
  });
}
export async function hashPassword(input: string) {
  const salt = randomBytes(24).toString('hex');
  return `${prefix}${salt}$${(await derive(input, salt)).toString('hex')}`;
}
export async function matchesPassword(input: unknown, stored?: string) {
  if (!stored || typeof input !== 'string' || !input || input.length > 1024) return false;
  // Backwards compatibility only. Successful sign-ins upgrade legacy records.
  if (!encoded(stored)) return timingSafeEqual(Buffer.from(digest(input)), Buffer.from(digest(stored)));
  const [, salt, key] = stored.split('$');
  if (!salt || !key || !/^[a-f0-9]{128}$/.test(key)) return false;
  return timingSafeEqual(await derive(input, salt), Buffer.from(key, 'hex'));
}
