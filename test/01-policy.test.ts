import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { keccak256, toHex, type Hex } from 'viem';

import { K1, K2, ROOT, SALT, setup, standard } from '../test-utils/helpers.js';

const USDC = 1_000_000n; // 6 decimals

void describe('KerbVault policy', async function () {
  void it('deposit credits the amount actually transferred (insufficient deposit moves encrypted 0)', async function () {
    const f = await setup();
    const { owner, outsider } = f.wallets;
    await f.token.write.mintPlain([owner.account.address, 50n * USDC]);
    const until = Number(await f.networkHelpers.time.latest()) + 86400;
    await f.token.write.setOperator([f.vault.address, until], { account: owner.account });
    await f.token.write.setOperator([f.vault.address, until], { account: outsider.account });

    const ok = await f.fhevm.helpers.encryptUint64({ value: 50n * USDC, contractAddress: f.vault.address, userAddress: owner.account.address });
    await f.vault.write.depositTreasury([ok.externalEuint64 as Hex, ok.inputProof as Hex], { account: owner.account });
    // outsider has no balance: token moves 0 instead of reverting
    const bad = await f.fhevm.helpers.encryptUint64({ value: 999n * USDC, contractAddress: f.vault.address, userAddress: outsider.account.address });
    await f.vault.write.depositTreasury([bad.externalEuint64 as Hex, bad.inputProof as Hex], { account: outsider.account });

    const total = (await f.vault.read.totalDepositedHandle()) as Hex;
    assert.equal(await f.readAmount(total), 50n * USDC);
    // owner can decrypt through the real user-decryption path
    const viaKms = await f.fhevm.helpers.decryptUint64({ euint64: total, contractAddress: f.vault.address, userAddress: owner.account.address });
    assert.equal(viaKms, 50n * USDC);
  });

  void it('happy path: allowlisted vendor, within caps -> merchant decrypts the exact amount', async function () {
    const f = await standard();
    const { settledHandle } = await f.spend(K1, 42n * USDC);
    const merchantView = await f.fhevm.helpers.decryptUint64({
      euint64: settledHandle,
      contractAddress: f.token.address,
      userAddress: f.wallets.merchant.account.address,
    });
    assert.equal(merchantView, 42n * USDC);
    const bal = (await f.token.read.confidentialBalanceOf([f.wallets.merchant.account.address])) as Hex;
    assert.equal(await f.readAmount(bal), 42n * USDC);
    const c = await f.clear(K1);
    assert.equal(c.spent, 42n * USDC);
    assert.equal(c.frozen, false);
    assert.equal(c.softPaused, false);
  });

  void it('amount > L_tx: pays 0 and latches encFrozen immediately; later valid spends pay 0', async function () {
    const f = await standard();
    const r1 = await f.spend(K1, 101n * USDC);
    assert.equal(await f.readAmount(r1.settledHandle), 0n);
    let c = await f.clear(K1);
    assert.equal(c.frozen, true);
    assert.equal(c.spent, 0n);
    const r2 = await f.spend(K1, 1n * USDC);
    assert.equal(await f.readAmount(r2.settledHandle), 0n);
    c = await f.clear(K1);
    assert.equal(c.spent, 0n);
  });

  void it('soft cap: frozen stays false, softPaused latches, clears on epoch rollover', async function () {
    const f = await standard(); // L_tx 100, L_day 250
    await f.spend(K1, 100n * USDC);
    await f.spend(K1, 100n * USDC);
    const hit = await f.spend(K1, 60n * USDC); // 260 > 250
    assert.equal(await f.readAmount(hit.settledHandle), 0n);
    let c = await f.clear(K1);
    assert.equal(c.frozen, false);
    assert.equal(c.softPaused, true);
    assert.equal(c.spent, 200n * USDC);

    // a smaller spend that would fit is still blocked for the rest of this epoch (documented UX trade-off)
    const small = await f.spend(K1, 10n * USDC);
    assert.equal(await f.readAmount(small.settledHandle), 0n);

    await f.networkHelpers.time.increase(86400);
    const after = await f.spend(K1, 10n * USDC);
    assert.equal(await f.readAmount(after.settledHandle), 10n * USDC);
    c = await f.clear(K1);
    assert.equal(c.softPaused, false);
    assert.equal(c.spent, 10n * USDC);
  });

  void it('hard freeze is NOT cleared by epoch rollover; Passkey unfreeze clears it', async function () {
    const f = await standard();
    await f.spend(K1, 500n * USDC);
    await f.networkHelpers.time.increase(3 * 86400);
    const r = await f.spend(K1, 1n * USDC);
    assert.equal(await f.readAmount(r.settledHandle), 0n);
    assert.equal((await f.clear(K1)).frozen, true);

    const auth = await f.adminAuth('unfreezeSession', keccak256(encodeK(K1)));
    await f.vault.write.unfreezeSession([K1, auth], { account: f.wallets.relayer.account });
    assert.equal((await f.clear(K1)).frozen, false);
    const ok = await f.spend(K1, 1n * USDC);
    assert.equal(await f.readAmount(ok.settledHandle), 1n * USDC);
  });

  void it('cross-compartment isolation: k1 frozen, k2 keeps working', async function () {
    const f = await standard();
    await f.configure(K2, { ...f.cfg, agentSigner: f.wallets.agent2.account.address }, 100n * USDC, 250n * USDC);
    await f.allowVendor(K2, ROOT, f.wallets.merchant.account.address, 1, SALT);
    await f.spend(K1, 999n * USDC);
    assert.equal((await f.clear(K1)).frozen, true);
    const r = await f.spend(K2, 5n * USDC, { agentWallet: f.wallets.agent2 });
    assert.equal(await f.readAmount(r.settledHandle), 5n * USDC);
    assert.equal((await f.clear(K2)).frozen, false);
  });

  void it('uint64 overflow is caught by FHESafeMath.tryAdd -> soft pause, no wrap-around', async function () {
    const MAX = 2n ** 64n - 1n;
    const f = await standard({ maxPerTx: MAX, daily: MAX });
    await f.spend(K1, MAX - 5n); // authorized (treasury too small, token moves 0, budget still charged: fails closed)
    const c1 = await f.clear(K1);
    assert.equal(c1.spent, MAX - 5n);
    const r = await f.spend(K1, 10n); // MAX-5 + 10 overflows
    assert.equal(await f.readAmount(r.settledHandle), 0n);
    const c2 = await f.clear(K1);
    assert.equal(c2.spent, MAX - 5n);
    assert.equal(c2.softPaused, true);
    assert.equal(c2.frozen, false);
  });

  void it('treasury shortfall: token moves encrypted 0, budget counts the authorized amount (fails closed)', async function () {
    const f = await standard({ maxPerTx: 2_000n * USDC, daily: 5_000n * USDC }); // treasury = 1,000
    const r = await f.spend(K1, 1_500n * USDC);
    assert.equal(await f.readAmount(r.settledHandle), 0n);
    assert.equal((await f.clear(K1)).spent, 1_500n * USDC);
  });
});

function encodeK(k: Hex): Hex {
  return k; // abi.encode(bytes32) == the 32 bytes themselves
}
void toHex;
