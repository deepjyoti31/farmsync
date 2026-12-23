/** Compares a secret someone sent with the right one, in the same time whatever was sent. Never true when none is set. */
export async function sameSecret(sent: string | null, secret: string): Promise<boolean> {
  if (!sent || !secret) return false;
  const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([digest(sent), digest(secret)]);
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]), 0) === 0;
}
