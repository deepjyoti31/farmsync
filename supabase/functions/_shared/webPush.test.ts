import { createPublicKey, verify } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sameSecret } from './secret';
import { authorization, encrypt, fromBase64Url, isPushService, sendPush, toBase64Url } from './webPush';

// The example of RFC 8291, section 5.
const receiver = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
const sender = {
  salt: fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw'),
  publicKey: fromBase64Url('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'),
  privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
};
const keys = { publicKey: toBase64Url(sender.publicKey), privateKey: sender.privateKey, subject: 'mailto:farm@example.com' };

describe('encrypt', () => {
  it('gives exactly the body of the example in the standard', async () => {
    const body = await encrypt('When I grow up, I want to be a watermelon', receiver, sender);
    expect(toBase64Url(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });
  it('uses new keys for every message', async () => {
    const [a, b] = await Promise.all([encrypt('x', receiver), encrypt('x', receiver)]);
    expect(toBase64Url(a.slice(0, 86))).not.toBe(toBase64Url(b.slice(0, 86)));
  });
});

describe('authorization', () => {
  it('is signed with the key of the sender, for this push service and half a day', async () => {
    const header = await authorization('https://fcm.googleapis.com/fcm/send/abc', keys, new Date('2026-12-23T00:00:00Z'));
    const [, token, publicKey] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
    expect(publicKey).toBe(keys.publicKey);
    const [head, claims, signature] = token.split('.');
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({ aud: 'https://fcm.googleapis.com', exp: Date.parse('2026-12-23T12:00:00Z') / 1000, sub: 'mailto:farm@example.com' });
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: toBase64Url(sender.publicKey.slice(1, 33)), y: toBase64Url(sender.publicKey.slice(33)) } });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true);
  });
});

describe('where messages may go', () => {
  it('only to the push services of browsers', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) {
      expect(isPushService(ok), ok).toBe(true);
    }
    for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evil.example/fcm.googleapis.com', 'https://169.254.169.254/latest', 'https://localhost/x', 'https://web.push.apple.com:8443/x', 'nonsense', '']) {
      expect(isPushService(bad), bad).toBe(false);
    }
  });
});

describe('sendPush', () => {
  afterEach(() => vi.unstubAllGlobals());
  const target = { ...receiver, endpoint: 'https://fcm.googleapis.com/fcm/send/abc' };
  const answer = (status: number) => {
    const fetched = vi.fn(async () => new Response(null, { status }));
    vi.stubGlobal('fetch', fetched);
    return fetched;
  };

  it('tells a sent message, a device that is gone and a failure apart', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [status, outcome] of [[201, 'sent'], [410, 'gone'], [404, 'gone'], [429, 'failed'], [500, 'failed']] as const) {
      answer(status);
      await expect(sendPush(target, 'x', keys), String(status)).resolves.toBe(outcome);
    }
    vi.stubGlobal('fetch', async () => { throw new TypeError('network'); });
    await expect(sendPush(target, 'x', keys)).resolves.toBe('failed');
  });
  it('sends nothing to an address that is not a push service', async () => {
    const fetched = answer(201);
    await expect(sendPush({ ...target, endpoint: 'https://evil.example/x' }, 'x', keys)).resolves.toBe('gone');
    expect(fetched).not.toHaveBeenCalled();
  });
});

it('accepts only the right secret, and nothing when none is set', async () => {
  await expect(sameSecret('abc', 'abc')).resolves.toBe(true);
  await expect(sameSecret('abd', 'abc')).resolves.toBe(false);
  await expect(sameSecret('', '')).resolves.toBe(false);
  await expect(sameSecret(null, '')).resolves.toBe(false);
  await expect(sameSecret('abc', '')).resolves.toBe(false);
});
