import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { keccak256, toHex } from 'viem';

import { K1, standard } from '../test-utils/helpers.js';

const USDC = 1_000_000n;

/** Deterministic PRNG so failures are reproducible (seed printed). */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

void describe('Stateful randomized invariants', async function () {
  for (const seed of [7, 1337, 20261217]) {
    void it(`seed ${seed}: S_k <= L_day, frozen => settled 0, agent never on ACL, frozen survives rollover`, async function () {
      const rnd = mulberry32(seed);
      const L_TX = 100n * USDC;
      const L_DAY = 250n * USDC;
      const f = await standard({ maxPerTx: L_TX, daily: L_DAY });
      const agent = f.wallets.agent.account.address;
      const model = { spent: 0n, frozen: false, soft: false };

      for (let step = 0; step < 30; step++) {
        const roll = rnd();
        if (roll < 0.12) {
          await f.networkHelpers.time.increase(86400);
          model.spent = 0n;
          model.soft = false; // frozen intentionally untouched
          continue;
        }
        if (roll < 0.17 && model.frozen) {
          await f.vault.write.unfreezeSession([K1, await f.adminAuth('unfreezeSession', keccak256(K1))], {
            account: f.wallets.relayer.account,
          });
          model.frozen = false;
          model.soft = false;
          continue;
        }
        const badVendor = roll > 0.95;
        const amt = BigInt(Math.floor(rnd() * 130)) * USDC; // sometimes > L_TX
        const r = await f.spend(K1, amt, badVendor ? { salt: keccak256(toHex(`bad-${step}`)) } : {});

        // reference model
        let paid = 0n;
        if (badVendor) {
          model.frozen = true;
        } else {
          const withinTx = amt <= L_TX;
          const withinDay = model.spent + amt <= L_DAY;
          const ok = !model.frozen && !model.soft && withinTx && withinDay;
          if (!withinTx) model.frozen = true;
          if (withinTx && !withinDay) model.soft = true;
          if (ok) {
            model.spent += amt;
            paid = amt;
          }
          if (model.frozen && !ok) assert.equal(await f.readAmount(r.settledHandle), 0n, 'frozen => settled 0');
          assert.equal(await f.readAmount(r.settledHandle), paid, `step ${step} paid`);
          assert.equal(await f.isAllowed(r.settledHandle, agent), false);
        }

        const c = await f.clear(K1);
        assert.ok(c.spent <= L_DAY, `S_k ${c.spent} > L_day`);
        assert.equal(c.spent, model.spent, `step ${step} spent`);
        assert.equal(c.frozen, model.frozen, `step ${step} frozen`);
        assert.equal(c.softPaused, model.soft, `step ${step} soft`);
        for (const h of Object.values(await f.handles(K1))) assert.equal(await f.isAllowed(h, agent), false);
      }
    });
  }
});
