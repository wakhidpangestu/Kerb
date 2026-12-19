import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeAbiParameters, getAbiItem, keccak256, toFunctionSelector, toHex, type Abi, type Address, type Hex } from 'viem';

import { ROOT, SALT, newPasskey, passkeySign, standard } from '../test-utils/helpers.js';

const KE = keccak256(toHex('escrow-compartment'));
const GSALT = keccak256(toHex('kerb-test-salt-gateway'));
const USDC = 1_000_000n;
const salt32 = (s: Hex) => encodeAbiParameters([{ type: 'bytes32' }], [s]);

async function world(opts: { maxPerTx?: bigint; daily?: bigint } = {}) {
  const f = await standard();
  const { agent, merchant, merchant2 } = f.wallets;
  const gw = await f.viem.deployContract('ConfidentialKerbGateway', [f.vault.address, agent.account.address]);
  await f.configure(KE, { agentSigner: gw.address, vendorGate: f.gate.address, vendorPolicyRoot: ROOT, minCooldownSec: 0 }, opts.maxPerTx ?? 100n * USDC, opts.daily ?? 250n * USDC);
  await f.allowVendor(KE, ROOT, gw.address, 1, GSALT);
  await f.allowVendor(KE, ROOT, merchant.account.address, 1, SALT);

  let n = 0;
  async function open(amount: bigint, o: { merchant?: Address; merchantSalt?: Hex; gatewaySalt?: Hex; ttl?: bigint; from?: typeof agent; h402?: Hex } = {}) {
    const sess = (await f.vault.read.getSession([KE])) as readonly unknown[];
    const now = BigInt(await f.networkHelpers.time.latest());
    const h402 = o.h402 ?? keccak256(toHex(`escrow-invoice-${++n}`));
    const enc = await f.fhevm.helpers.encryptUint64({ value: amount, contractAddress: f.vault.address, userAddress: gw.address });
    const req = { k: KE, merchant: o.merchant ?? merchant.account.address, catId: 1, h402, deadline: now + 3600n, nonce: sess[6] as bigint, ttl: o.ttl ?? 3600n };
    const hash = await gw.write.openEscrow([req, enc.externalEuint64 as Hex, enc.inputProof as Hex, salt32(o.gatewaySalt ?? GSALT), salt32(o.merchantSalt ?? SALT)], {
      account: (o.from ?? agent).account,
    });
    await f.publicClient.waitForTransactionReceipt({ hash });
    const id = (await gw.read.escrowIdOf([KE, h402])) as Hex;
    return { id, h402, hash };
  }
  const escrow = async (id: Hex) => {
    const [, m, expiry, state, handle] = (await gw.read.getEscrow([id])) as readonly [Hex, Address, bigint, number, Hex];
    return { merchant: m, expiry, state, handle };
  };
  const balance = async (who: Address) => {
    const h = (await f.token.read.confidentialBalanceOf([who])) as Hex;
    return BigInt(h) === 0n ? 0n : f.readAmount(h);
  };
  const ownerAuth = async (name: 'ownerRelease' | 'ownerRefund', id: Hex, pk = f.pk) => {
    return passkeySign(pk, (await gw.read.ownerChallenge([toFunctionSel(gw.abi as Abi, name), id])) as Hex);
  };
  return { f, gw, open, escrow, balance, ownerAuth, merchant, merchant2, agent };
}

const toFunctionSel = (abi: Abi, name: string) => toFunctionSelector(getAbiItem({ abi, name }) as never);

void describe('ConfidentialKerbGateway: pay-on-delivery escrow behind KerbVault', function () {
  void it('open holds the encrypted amount in the gateway; agent release pays the merchant once', async function () {
    const { open, escrow, balance, gw, merchant, f } = await world();
    const before = await balance(merchant.account.address);
    const { id } = await open(5n * USDC);
    const e = await escrow(id);
    assert.equal(e.state, 1);
    assert.equal(await balance(gw.address), 5n * USDC);
    await gw.write.release([id], { account: f.wallets.agent.account });
    assert.equal((await escrow(id)).state, 2);
    assert.equal(await balance(merchant.account.address), before + 5n * USDC);
    assert.equal(await balance(gw.address), 0n);
    await assert.rejects(gw.write.release([id], { account: f.wallets.agent.account }), /NotOpen/);
  });

  void it('only the configured agent can open or release', async function () {
    const { open, gw, merchant2 } = await world();
    await assert.rejects(open(1n * USDC, { from: merchant2 }), /NotAgent/);
    const { id } = await open(1n * USDC);
    await assert.rejects(gw.write.release([id], { account: merchant2.account }), /NotAgent/);
  });

  void it('a merchant without a commitment is refused before any spend', async function () {
    const { open, f, merchant2 } = await world();
    const nonce = ((await f.vault.read.getSession([KE])) as readonly unknown[])[6];
    await assert.rejects(open(1n * USDC, { merchant: merchant2.account.address }), /UnknownMerchant/);
    assert.equal(((await f.vault.read.getSession([KE])) as readonly unknown[])[6], nonce);
  });

  void it('a forged gateway salt: vault latches the compartment frozen, no escrow is created', async function () {
    const { open, escrow, f } = await world();
    const { id } = await open(1n * USDC, { gatewaySalt: keccak256(toHex('forged')) });
    assert.equal((await escrow(id)).state, 0);
    assert.equal((await f.clear(KE)).frozen, true);
  });

  void it('over the per-tx cap: the escrow holds an encrypted 0 and the compartment freezes', async function () {
    const { open, escrow, f, gw, balance } = await world({ maxPerTx: 10n * USDC });
    const { id } = await open(50n * USDC);
    const e = await escrow(id);
    assert.equal(e.state, 1);
    assert.equal(await f.readAmount(e.handle), 0n);
    assert.equal(await balance(gw.address), 0n);
    assert.equal((await f.clear(KE)).frozen, true);
  });

  void it('refund: not before expiry; after expiry anyone returns the funds to the vault', async function () {
    const { open, gw, f, balance, merchant2, escrow } = await world();
    const vaultBefore = await balance(f.vault.address);
    const { id } = await open(7n * USDC, { ttl: 600n });
    assert.equal(await balance(f.vault.address), vaultBefore - 7n * USDC);
    await assert.rejects(gw.write.refund([id], { account: merchant2.account }), /NotExpired/);
    await f.networkHelpers.time.increase(601);
    await gw.write.refund([id], { account: merchant2.account });
    assert.equal((await escrow(id)).state, 3);
    assert.equal(await balance(f.vault.address), vaultBefore);
    await assert.rejects(gw.write.release([id], { account: f.wallets.agent.account }), /NotOpen/);
  });

  void it('owner Passkey can release or refund early; replay and foreign keys fail', async function () {
    const { open, gw, ownerAuth, merchant, balance, f } = await world();
    const a = await open(3n * USDC);
    const auth = await ownerAuth('ownerRelease', a.id);
    await gw.write.ownerRelease([a.id, auth], { account: f.wallets.relayer.account });
    assert.equal(await balance(gw.address), 0n);
    assert.ok((await balance(merchant.account.address)) >= 3n * USDC);

    const b = await open(4n * USDC);
    await assert.rejects(gw.write.ownerRefund([b.id, auth], { account: f.wallets.relayer.account }), /PasskeyInvalid/);
    await assert.rejects(gw.write.ownerRefund([b.id, await ownerAuth('ownerRefund', b.id, newPasskey())], { account: f.wallets.relayer.account }), /PasskeyInvalid/);
    await assert.rejects(gw.write.ownerRefund([b.id, await ownerAuth('ownerRelease', b.id)], { account: f.wallets.relayer.account }), /PasskeyInvalid/);
    await gw.write.ownerRefund([b.id, await ownerAuth('ownerRefund', b.id)], { account: f.wallets.relayer.account });
    assert.equal(await balance(gw.address), 0n);
  });

  void it('ttl bounds and one escrow per invoice', async function () {
    const { open } = await world();
    await assert.rejects(open(1n * USDC, { ttl: 0n }), /BadTtl/);
    await assert.rejects(open(1n * USDC, { ttl: 7n * 86400n + 1n }), /BadTtl/);
    const { h402 } = await open(1n * USDC);
    await assert.rejects(open(1n * USDC, { h402 }), /EscrowExists/);
  });
});
