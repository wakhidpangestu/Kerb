import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { keccak256, toHex, type Hex } from 'viem';

import { K1, newPasskey, passkeySign, setup, standard } from '../test-utils/helpers.js';

void describe('Passkey verifier (OpenZeppelin WebAuthn + rpIdHash + origin)', async function () {
  const challenge = keccak256(toHex('kerb-challenge'));

  void it('UP=1 and UV=1 passes; every malformed variant fails', async function () {
    const f = await setup();
    const v = (p: ReturnType<typeof passkeySign>, pk = f.pk) => f.verifier.read.verify([challenge, p, pk.qx, pk.qy]);
    assert.equal(await v(passkeySign(f.pk, challenge)), true);
    assert.equal(await v(passkeySign(f.pk, challenge, { flags: 0x04 })), false, 'UP=0');
    assert.equal(await v(passkeySign(f.pk, challenge, { flags: 0x01 })), false, 'UV=0');
    assert.equal(await v(passkeySign(f.pk, challenge, { origin: 'https://evil.example' })), false, 'wrong origin');
    assert.equal(await v(passkeySign(f.pk, challenge, { rpId: 'evil.example' })), false, 'wrong rpId');
    assert.equal(await v(passkeySign(f.pk, challenge, { type: 'webauthn.create' })), false, 'wrong type');
    assert.equal(await v(passkeySign(f.pk, challenge, { overrideChallenge: keccak256(toHex('other')) })), false, 'wrong challenge');
    assert.equal(await v(passkeySign(newPasskey(), challenge)), false, 'other key');
    const good = passkeySign(f.pk, challenge);
    assert.equal(await v({ ...good, originIndex: good.originIndex + 1n }), false, 'shifted origin index');
    assert.equal(await v({ ...good, originIndex: 10_000n }), false, 'out-of-range origin index');
  });

  void it('adminNonce replay: the same signed unfreeze cannot be used twice', async function () {
    const f = await standard();
    await f.spend(K1, 10n ** 12n); // freeze
    const auth = await f.adminAuth('unfreezeSession', keccak256(K1));
    await f.vault.write.unfreezeSession([K1, auth], { account: f.wallets.relayer.account });
    await assert.rejects(f.vault.write.unfreezeSession([K1, auth], { account: f.wallets.relayer.account }), /PasskeyInvalid/);
  });

  void it('a signature for one action cannot authorize another (selector + params bound)', async function () {
    const f = await standard();
    const auth = await f.adminAuth('unfreezeSession', keccak256(K1));
    await assert.rejects(
      f.vault.write.grantAuditorAccess([K1, f.wallets.agent.account.address, auth], { account: f.wallets.agent.account }),
      /PasskeyInvalid/,
    );
  });

  void it('rotatePasskey: old key stops working, new key works', async function () {
    const f = await standard();
    const next = newPasskey();
    const { encodeAbiParameters } = await import('viem');
    const ph = keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [next.qx, next.qy]));
    await f.vault.write.rotatePasskey([next.qx, next.qy, await f.adminAuth('rotatePasskey', ph)], { account: f.wallets.relayer.account });
    const oldAuth = await f.adminAuth('unfreezeSession', keccak256(K1));
    await assert.rejects(f.vault.write.unfreezeSession([K1, oldAuth], { account: f.wallets.relayer.account }), /PasskeyInvalid/);
    const ch = (await f.vault.read.adminChallenge([f.sel('unfreezeSession'), keccak256(K1)])) as Hex;
    await f.vault.write.unfreezeSession([K1, passkeySign(next, ch)], { account: f.wallets.relayer.account });
  });

  void it('reports verify gas on this network (native 0x100 if present, else OZ Solidity fallback)', async function () {
    const f = await setup();
    const p = passkeySign(f.pk, challenge);
    const gas = await f.publicClient.estimateContractGas({
      address: f.verifier.address,
      abi: f.verifier.abi,
      functionName: 'verify',
      args: [challenge, p, f.pk.qx, f.pk.qy],
    });
    const code = await f.publicClient.call({
      to: '0x0000000000000000000000000000000000000100',
      data: ('0x' + '00'.repeat(160)) as Hex,
    });
    console.log(`    [measured, local EDR] verifier.verify gas estimate = ${gas}; 0x100 returned ${code.data ?? '0x (empty)'}`);
    assert.ok(gas > 0n);
  });
});
