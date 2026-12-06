/**
 * Password hashing with scrypt (Node's built-in). Stored form:
 *   scrypt$<log2 N>$<r>$<p>$<salt b64url>$<hash b64url>
 * Parameters travel with the hash so they can be raised later without
 * breaking existing accounts.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'crypto';

const LOG_N = 15; // N = 32768; with r=8, p=3 this is one of OWASP's recommended settings
const R = 8;
const P = 3;
const KEY_LEN = 32;

function derive(password: string, salt: Buffer, logN: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize('NFKC'),
      salt,
      KEY_LEN,
      { N: 2 ** logN, r, p, maxmem: 128 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, LOG_N, R, P);
  return ['scrypt', LOG_N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, logN, r, p, saltB64, hashB64] = parts;
  try {
    const expected = Buffer.from(hashB64, 'base64url');
    const actual = await derive(password, Buffer.from(saltB64, 'base64url'), Number(logN), Number(r), Number(p));
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/** A hash to verify against when the email is unknown, so both paths take the same time. */
let dummy: Promise<string> | null = null;
export function dummyHash(): Promise<string> {
  if (!dummy) dummy = hashPassword(randomBytes(12).toString('hex'));
  return dummy;
}
