import { createHash, sign as nodeSign, type KeyObject } from 'node:crypto';

import { toHex, type Hex } from 'viem';

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest();

/** WebAuthn get() assertion (UP=1, UV=1) produced by a software P-256 key, in the shape the verifier expects. */
export function signAssertion(key: KeyObject, challenge: Hex, rpId: string, origin: string) {
  const authData = Buffer.concat([sha256(rpId), Buffer.from([0x05]), Buffer.from([0, 0, 0, 1])]);
  const ch = Buffer.from(challenge.slice(2), 'hex').toString('base64url');
  const cdj = `{"type":"webauthn.get","challenge":"${ch}","origin":"${origin}","crossOrigin":false}`;
  const sig = nodeSign('sha256', Buffer.concat([authData, sha256(cdj)]), { key, dsaEncoding: 'ieee-p1363' });
  const r = BigInt(toHex(sig.subarray(0, 32)));
  let s = BigInt(toHex(sig.subarray(32, 64)));
  if (s > N / 2n) s = N - s;
  return {
    auth: {
      r: toHex(r, { size: 32 }),
      s: toHex(s, { size: 32 }),
      challengeIndex: BigInt(cdj.indexOf('"challenge"')),
      typeIndex: BigInt(cdj.indexOf('"type"')),
      authenticatorData: toHex(authData),
      clientDataJSON: cdj,
    },
    originIndex: BigInt(cdj.indexOf('"origin"')),
  };
}
