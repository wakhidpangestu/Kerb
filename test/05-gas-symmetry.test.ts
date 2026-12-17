import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { K1, standard } from '../test-utils/helpers.js';

const USDC = 1_000_000n;

void describe('Gas & event symmetry across encrypted outcomes', async function () {
  void it('accepted / soft-paused / hard-frozen / already-frozen use one code path and one event shape', async function () {
    const f = await standard(); // L_tx 100, L_day 250
    // warm up: first spend initializes merchant balance & spent counter storage
    await f.spend(K1, 1n * USDC);
    const accepted = await f.spend(K1, 50n * USDC);
    await f.spend(K1, 100n * USDC);
    const soft = await f.spend(K1, 100n * USDC); // 251 > 250
    await f.networkHelpers.time.increase(86400);
    await f.spend(K1, 1n * USDC); // after rollover, warm
    const hard = await f.spend(K1, 101n * USDC);
    const frozenAgain = await f.spend(K1, 1n * USDC);

    assert.equal(await f.readAmount(accepted.settledHandle), 50n * USDC);
    assert.equal(await f.readAmount(soft.settledHandle), 0n);
    assert.equal(await f.readAmount(hard.settledHandle), 0n);
    assert.equal(await f.readAmount(frozenAgain.settledHandle), 0n);

    const rows = { accepted, soft, hard, frozenAgain };
    const gas = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.receipt.gasUsed]));
    const logs = Object.values(rows).map((r) => r.receipt.logs.length);
    console.log('    [measured, local EDR mock] gasUsed:', JSON.stringify(gas, (_, v) => (typeof v === 'bigint' ? Number(v) : v)));
    console.log('    log counts:', logs.join(', '));
    assert.equal(new Set(logs).size, 1, 'same number of logs for every outcome');
    // Same emitters and same event signatures in the same order => identical FHE op sequence and token path.
    const shape = (r: typeof accepted) => r.receipt.logs.map((l) => `${l.address.toLowerCase()}:${l.topics[0]}`).join('|');
    const shapes = new Set(Object.values(rows).map(shape));
    assert.equal(shapes.size, 1, 'identical log shape (emitter + event signature sequence) for every outcome');

    // Gas is reported, not asserted equal: the local cleartext mock stores every FHE result's PLAINTEXT in
    // CleartextDB.plaintexts, so a nonzero result costs a 22.1k SSTORE and a zero result 2.2k. That makes a
    // blocked spend (more zeros) cheaper in mock only; the real coprocessor stores no plaintext on-chain.
    // Real Chain 97 gas symmetry is measured in Phase 3 (TESTNET_BENCHMARKS.md).
    const values = Object.values(gas).map(Number);
    const spread = Math.max(...values) - Math.min(...values);
    console.log(`    max-min spread (mock, includes CleartextDB zero/nonzero SSTOREs) = ${spread} gas`);
    assert.ok(spread < 4 * 22_100, `spread ${spread} exceeds the CleartextDB zero/nonzero explanation budget`);
  });
});
