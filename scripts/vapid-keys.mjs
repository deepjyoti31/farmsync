// Makes the pair of keys that identifies this installation to the push
// services of the browsers. Run it once: node scripts/vapid-keys.mjs
import { generateKeyPairSync } from 'node:crypto';

const { x, y, d } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
const publicKey = Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]).toString('base64url');

console.log(`Public, for the web app (VITE_VAPID_PUBLIC_KEY) and the function (VAPID_PUBLIC_KEY):
${publicKey}

Private, for the function only (VAPID_PRIVATE_KEY). Do not store it in the repository:
${d}`);
