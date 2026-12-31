import * as Crypto from 'expo-crypto';

const PKCE_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

export function normalizePhone(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) digits = `38${digits}`;
  else if (digits.length === 9) digits = `380${digits}`;
  else if (digits.length === 11 && digits.startsWith('80')) digits = `3${digits}`;
  if (digits.length !== 12 || !digits.startsWith('380')) {
    throw new Error('Введіть український номер: +380XXXXXXXXX або 0XXXXXXXXX');
  }
  return `+${digits}`;
}

export async function generatePkce(length = 128): Promise<{ verifier: string; challenge: string }> {
  let verifier = '';
  const bytes = await Crypto.getRandomBytesAsync(length);
  for (let i = 0; i < length; i += 1) {
    verifier += PKCE_CHARSET[bytes[i] % PKCE_CHARSET.length];
  }
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    verifier,
    { encoding: Crypto.CryptoEncoding.BASE64 },
  );
  // digestStringAsync BASE64 is standard base64; need base64url without padding
  const challenge = digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return { verifier, challenge };
}
