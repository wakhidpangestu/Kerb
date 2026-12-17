import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeAbiParameters, keccak256, toHex, type Hex } from 'viem';

import { K1, ROOT, SESSION_CFG_TUPLE, standard } from '../test-utils/helpers.js';

const USDC = 1_000_000n;

void describe('KerbVault negative paths', async function () {
  void it('wrong salt: no revert, no transfer, encFrozen latched, zero settled handle', async function () {
    const f = await standard();
    const r = await f.spend(K1, 1n * USDC, { salt: keccak256(toHex('wrong')) });
    assert.equal(r.receipt.status, 'success');
    assert.equal(r.settledHandle, `0x${'00'.repeat(32)}`);
    assert.equal((await f.clear(K1)).frozen, true);
  });

  void it('non-allowlisted recipient: caught -> frozen, no revert', async function () {
    const f = await standard();
    const r = await f.spend(K1, 1n * USDC, { recipient: f.wallets.merchant2.account.address });
    assert.equal(r.receipt.status, 'success');
    assert.equal((await f.clear(K1)).frozen, true);
    const bal = (await f.token.read.confidentialBalanceOf([f.wallets.merchant2.account.address])) as Hex;
    assert.equal(BigInt(bal), 0n); // never even initialized
  });

  for (const [mode, name] of [
    [0, 'reverting'],
    [1, 'gas-burning'],
    [2, 'empty-return'],
    [3, 'long-return'],
    [4, 'returns 2'],
  ] as const) {
    void it(`malicious gate (${name}): caught -> frozen, spend tx does not revert`, async function () {
      const f = await standard();
      const bad = await f.viem.deployContract('MaliciousGate', [mode]);
      await f.configure(K1, { ...f.cfg, vendorGate: bad.address }, 100n * USDC, 250n * USDC);
      const r = await f.spend(K1, 1n * USDC, { gas: 3_000_000n });
      assert.equal(r.receipt.status, 'success');
      assert.equal((await f.clear(K1)).frozen, true);
    });
  }

  void it('control: an always-true gate settles (proves the gate path is what decides)', async function () {
    const f = await standard();
    const good = await f.viem.deployContract('MaliciousGate', [5]);
    await f.configure(K1, { ...f.cfg, vendorGate: good.address }, 100n * USDC, 250n * USDC);
    const r = await f.spend(K1, 3n * USDC);
    assert.equal(await f.readAmount(r.settledHandle), 3n * USDC);
  });

  void it('expired deadline reverts', async function () {
    const f = await standard();
    const now = BigInt(await f.networkHelpers.time.latest());
    await assert.rejects(f.spend(K1, 1n * USDC, { deadline: now - 1n }), /Expired/);
  });

  void it('nonce replay reverts', async function () {
    const f = await standard();
    await f.spend(K1, 1n * USDC, { nonce: 0n });
    await assert.rejects(f.spend(K1, 1n * USDC, { nonce: 0n }), /BadNonce/);
  });

  void it('h402 replay reverts (domain-separated per compartment)', async function () {
    const f = await standard();
    const h402 = keccak256(toHex('same-invoice'));
    await f.spend(K1, 1n * USDC, { h402 });
    await assert.rejects(f.spend(K1, 1n * USDC, { h402 }), /ChallengeReplayed/);
  });

  void it('cooldown violation reverts', async function () {
    const f = await standard({ cooldown: 60 });
    await f.spend(K1, 1n * USDC);
    await assert.rejects(f.spend(K1, 1n * USDC), /Cooldown/);
    await f.networkHelpers.time.increase(61);
    await f.spend(K1, 1n * USDC);
  });

  void it('only the compartment agent can spend', async function () {
    const f = await standard();
    await assert.rejects(f.spend(K1, 1n * USDC, { agentWallet: f.wallets.outsider }), /NotAgent/);
  });

  void it('emergency pause blocks every compartment at Layer 3, unpause restores', async function () {
    const f = await standard();
    const ph = (p: boolean) => keccak256(encodeAbiParameters([{ type: 'bool' }], [p]));
    await f.vault.write.setEmergencyPause([true, await f.adminAuth('setEmergencyPause', ph(true))], { account: f.wallets.relayer.account });
    await assert.rejects(f.spend(K1, 1n * USDC), /EmergencyPaused/);
    await f.vault.write.setEmergencyPause([false, await f.adminAuth('setEmergencyPause', ph(false))], { account: f.wallets.relayer.account });
    const r = await f.spend(K1, 1n * USDC);
    assert.equal(await f.readAmount(r.settledHandle), 1n * USDC);
  });

  void it('agent cannot change policy: configureSession without the Passkey reverts', async function () {
    const f = await standard();
    const forged = await f.adminAuth('configureSession', keccak256(toHex('something else')));
    const enc = await f.fhevm.client.encryptValues({
      values: [{ type: 'euint64', value: 10n ** 15n }, { type: 'euint64', value: 10n ** 15n }],
      contractAddress: f.vault.address,
      userAddress: f.wallets.agent.account.address,
    });
    const [h1, h2] = enc.encryptedValues as unknown as Hex[];
    await assert.rejects(
      f.vault.write.configureSession([K1, f.cfg, h1, h2, enc.inputProof as Hex, forged], { account: f.wallets.agent.account }),
      /PasskeyInvalid/,
    );
    void SESSION_CFG_TUPLE;
    void ROOT;
  });

  void it('spend on an unconfigured compartment reverts', async function () {
    const f = await standard();
    await assert.rejects(f.spend(keccak256(toHex('nope')), 1n * USDC, { nonce: 0n }), /SessionInactive/);
  });
});
