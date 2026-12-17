import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeAbiParameters, keccak256, type Hex } from 'viem';

import { K1, standard } from '../test-utils/helpers.js';

const USDC = 1_000_000n;

void describe('ACL hygiene', async function () {
  void it('agentSigner has no ACL on any policy/state handle; owner has all; vault keeps its own', async function () {
    const f = await standard();
    await f.spend(K1, 5n * USDC);
    const h = await f.handles(K1);
    for (const [name, handle] of Object.entries(h)) {
      assert.equal(await f.isAllowed(handle, f.wallets.agent.account.address), false, `agent on ${name}`);
      assert.equal(await f.isAllowed(handle, f.wallets.merchant.account.address), false, `merchant on ${name}`);
      assert.equal(await f.isAllowed(handle, f.wallets.owner.account.address), true, `owner on ${name}`);
      assert.equal(await f.isAllowed(handle, f.vault.address), true, `vault on ${name}`);
    }
  });

  void it('agent cannot user-decrypt a policy handle', async function () {
    const f = await standard();
    const h = await f.handles(K1);
    await assert.rejects(
      f.fhevm.helpers.decryptUint64({ euint64: h.maxPerTx as Hex, contractAddress: f.vault.address, userAddress: f.wallets.agent.account.address }),
    );
    const owner = await f.fhevm.helpers.decryptUint64({ euint64: h.maxPerTx as Hex, contractAddress: f.vault.address, userAddress: f.wallets.owner.account.address });
    assert.equal(owner, 100n * USDC);
  });

  void it('settled handle: recipient + owner allowed; agent and other merchants not', async function () {
    const f = await standard();
    const { settledHandle } = await f.spend(K1, 7n * USDC);
    assert.equal(await f.isAllowed(settledHandle, f.wallets.merchant.account.address), true);
    assert.equal(await f.isAllowed(settledHandle, f.wallets.owner.account.address), true);
    assert.equal(await f.isAllowed(settledHandle, f.wallets.agent.account.address), false);
    assert.equal(await f.isAllowed(settledHandle, f.wallets.merchant2.account.address), false);
    assert.equal(await f.isAllowed(settledHandle, f.wallets.auditor.account.address), false);
  });

  void it('auditor sees only settled amounts of spends made after the grant', async function () {
    const f = await standard();
    const before = await f.spend(K1, 1n * USDC);
    const ph = keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'address' }], [K1, f.wallets.auditor.account.address]));
    await f.vault.write.grantAuditorAccess([K1, f.wallets.auditor.account.address, await f.adminAuth('grantAuditorAccess', ph)], {
      account: f.wallets.relayer.account,
    });
    const after = await f.spend(K1, 2n * USDC);
    const aud = f.wallets.auditor.account.address;
    assert.equal(await f.isAllowed(before.settledHandle, aud), false);
    assert.equal(await f.isAllowed(after.settledHandle, aud), true);
    const v = await f.fhevm.helpers.decryptUint64({ euint64: after.settledHandle, contractAddress: f.vault.address, userAddress: aud });
    assert.equal(v, 2n * USDC);
    for (const handle of Object.values(await f.handles(K1))) {
      assert.equal(await f.isAllowed(handle, aud), false);
    }
  });

  void it('source contains no makePubliclyDecryptable and no allow(…, agentSigner)', async function () {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../contracts/KerbVault.sol', import.meta.url), 'utf8');
    const code = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(/makePubliclyDecryptable/.test(code), false);
    assert.equal(/allow\([^)]*agentSigner/.test(code), false);
  });
});
