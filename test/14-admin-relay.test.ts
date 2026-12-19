import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';

import { keccak256, type Hex } from 'viem';

import { AdminRelay, paramsHashOf, selectorOf, type AdminOp } from '../packages/api/src/admin.ts';
import { KerbApi } from '../packages/api/src/server.ts';
import { K1, K2, LOCAL_ACL, ROOT, newPasskey, passkeySign, standard } from '../test-utils/helpers.js';

const OWNER = 'owner-test-token';
const apis: KerbApi[] = [];
after(async () => {
  for (const a of apis) await a.close();
});

const toJson = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x));

async function world() {
  const f = await standard();
  const relay = new AdminRelay({ publicClient: f.publicClient as never, walletClient: f.wallets.relayer as never, vault: f.vault.address });
  const api = new KerbApi({ publicClient: f.publicClient as never, vault: f.vault.address, token: f.token.address, acl: LOCAL_ACL, ownerApiToken: OWNER, admin: relay, pollMs: 60_000 });
  const base = await api.listen(0);
  apis.push(api);
  const call = async (path: string, body?: unknown, token: string | null = OWNER) => {
    const res = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: toJson(body) }),
    });
    return { code: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  /** prepare -> owner signs the returned challenge with the Passkey -> submit */
  const run = async (action: AdminOp, pk = f.pk) => {
    const prep = await call('/api/admin/prepare', action);
    assert.equal(prep.code, 200);
    return call('/api/admin/submit', { action, passkey: passkeySign(pk, prep.body.challenge as Hex) });
  };
  return { f, relay, call, run };
}

void describe('admin relay: Passkey-authorised owner actions, relayer pays gas', function () {
  void it('paramsHash and selector match what KerbVault signs over', async function () {
    const { f } = await world();
    const a: AdminOp = { op: 'grantAuditorAccess', k: K1, auditor: f.wallets.auditor.account.address };
    const ours = (await f.vault.read.adminChallenge([selectorOf(a.op), paramsHashOf(a)])) as Hex;
    assert.equal(selectorOf('unfreezeSession'), f.sel('unfreezeSession'));
    assert.equal(paramsHashOf({ op: 'unfreezeSession', k: K1 }), keccak256(K1));
    assert.match(ours, /^0x[0-9a-f]{64}$/);
  });

  void it('every admin route needs the owner token', async function () {
    const { call } = await world();
    assert.equal((await call('/api/admin/info', undefined, null)).code, 401);
    assert.equal((await call('/api/admin/prepare', { op: 'setEmergencyPause', paused: true }, 'wrong')).code, 401);
    const info = await call('/api/admin/info');
    assert.equal(info.code, 200);
    assert.equal(info.body.adminNonce, '2');
  });

  void it('unfreeze over the API: frozen compartment is live again, relayer paid the gas', async function () {
    const { f, run, relay } = await world();
    await f.spend(K1, 10n ** 12n);
    assert.equal((await f.clear(K1)).frozen, true);
    const r = await run({ op: 'unfreezeSession', k: K1 });
    assert.equal(r.code, 200, toJson(r.body));
    assert.equal((await f.clear(K1)).frozen, false);
    const tx = await f.publicClient.getTransaction({ hash: r.body.txHash as Hex });
    assert.equal(tx.from.toLowerCase(), relay.relayer.toLowerCase());
  });

  void it('a foreign Passkey is refused before any tx (403, nonce unchanged)', async function () {
    const { f, run } = await world();
    const before = await f.vault.read.adminNonce();
    const blk = await f.publicClient.getBlockNumber();
    const r = await run({ op: 'setEmergencyPause', paused: true }, newPasskey());
    assert.equal(r.code, 403);
    assert.equal(r.body.error, 'PASSKEY_INVALID');
    assert.equal(await f.vault.read.adminNonce(), before);
    assert.equal(await f.publicClient.getBlockNumber(), blk);
    assert.equal(await f.vault.read.emergencyPaused(), false);
  });

  void it('a signature cannot be replayed or moved to another action', async function () {
    const { f, call } = await world();
    const pause: AdminOp = { op: 'setEmergencyPause', paused: true };
    const prep = await call('/api/admin/prepare', pause);
    const passkey = passkeySign(f.pk, prep.body.challenge as Hex);
    assert.equal((await call('/api/admin/submit', { action: { op: 'setEmergencyPause', paused: false }, passkey })).code, 403);
    assert.equal((await call('/api/admin/submit', { action: pause, passkey })).code, 200);
    assert.equal(await f.vault.read.emergencyPaused(), true);
    assert.equal((await call('/api/admin/submit', { action: pause, passkey })).code, 403, 'adminNonce moved on');
  });

  void it('configureSession with caps encrypted for the relayer creates a new compartment', async function () {
    const { f, run, relay } = await world();
    const enc = await f.fhevm.client.encryptValues({
      values: [
        { type: 'euint64', value: 7_000_000n },
        { type: 'euint64', value: 9_000_000n },
      ],
      contractAddress: f.vault.address,
      userAddress: relay.relayer,
    });
    const [h1, h2] = enc.encryptedValues as unknown as Hex[];
    const r = await run({
      op: 'configureSession',
      k: K2,
      cfg: { agentSigner: f.wallets.agent2.account.address, vendorGate: f.gate.address, vendorPolicyRoot: ROOT, minCooldownSec: 0 },
      extMaxPerTx: h1!,
      extDailyBudget: h2!,
      inputProof: enc.inputProof as Hex,
    });
    assert.equal(r.code, 200, toJson(r.body));
    const c = await f.clear(K2);
    assert.equal(c.maxPerTx, 7_000_000n);
    assert.equal(c.dailyBudget, 9_000_000n);
  });

  void it('malformed actions are rejected with 400 and never reach the chain', async function () {
    const { call } = await world();
    assert.equal((await call('/api/admin/prepare', { op: 'drain' })).code, 400);
    assert.equal((await call('/api/admin/prepare', { op: 'unfreezeSession', k: '0x1234' })).code, 400);
    assert.equal((await call('/api/admin/prepare', { op: 'setEmergencyPause', paused: true, extra: 1 })).code, 400);
    assert.equal((await call('/api/admin/submit', { action: { op: 'setEmergencyPause', paused: true } })).code, 400);
  });
});
