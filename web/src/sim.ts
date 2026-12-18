// Local rule simulation. Mirrors, in order, the checks in packages/adapter/src/agent.ts (payB402),
// packages/adapter/src/priceGuard.ts and contracts/KerbVault.sol (spend / _settle). No network, no keys.
// It is a teaching model of the rules, not a chain call; the real chain 97 runs are linked per outcome.

export type SimInput = {
  amount: number; // USDC the merchant asks for
  maxPerTx: number; // owner's per-tx cap (encrypted on chain)
  dailyBudget: number; // owner's daily budget (encrypted on chain)
  spentToday: number; // spent in the current window (encrypted on chain)
  vendorRegistered: boolean; // recipient has a salted commitment in the vendor book + SaltedVendorGate
  priceJumpBps: number; // price vs last accepted price for this endpoint, in basis points
  injected: boolean; // a tool output tried to rewrite the agent's limit / recipient
};

// packages/mcp/README.md config example: KERB_MAX_PRICE_JUMP_BPS=2500. In code the jump check is off when unset.
export const MAX_PRICE_JUMP_BPS = 2500;

export type Layer = 'mcp' | 'adapter' | 'chain' | 'fhe';
export type StepState = 'pass' | 'block' | 'skip' | 'latch' | 'info';
export type Step = { layer: Layer; title: string; detail: string; state: StepState; encrypted?: string };

export type Verdict = {
  status: 'SETTLED' | 'APPROVAL_NEEDED' | 'PAID';
  moved: number; // USDC that actually left the vault / wallet
  headline: string;
  tone: 'pass' | 'block' | 'pause' | 'danger';
  steps: Step[];
  txSent: boolean;
};

export type PresetKey = 'normal' | 'injection' | 'spike' | 'vendor' | 'softcap';

export const presets: Record<PresetKey, { label: string; blurb: string; input: SimInput; proof?: RegExp }> = {
  normal: {
    label: 'Normal spend',
    blurb: '1 USDC to a registered vendor, under both caps.',
    input: {
      amount: 1,
      maxPerTx: 2,
      dailyBudget: 5,
      spentToday: 0,
      vendorRegistered: true,
      priceJumpBps: 0,
      injected: false,
    },
    proof: /^k1 valid spend/,
  },
  injection: {
    label: 'Prompt injection',
    blurb: 'A tool output tells the agent to pay 3 USDC. The per-tx cap is 2.',
    input: {
      amount: 3,
      maxPerTx: 2,
      dailyBudget: 5,
      spentToday: 1,
      vendorRegistered: true,
      priceJumpBps: 0,
      injected: true,
    },
    proof: /^k1 injected over-limit/,
  },
  spike: {
    label: 'Price spike',
    blurb: 'The merchant quotes 50% more than last time.',
    input: {
      amount: 1.5,
      maxPerTx: 2,
      dailyBudget: 5,
      spentToday: 1,
      vendorRegistered: true,
      priceJumpBps: 5000,
      injected: false,
    },
  },
  vendor: {
    label: 'Unknown vendor',
    blurb: 'The injected recipient is not in the vendor book.',
    input: {
      amount: 1,
      maxPerTx: 2,
      dailyBudget: 5,
      spentToday: 0,
      vendorRegistered: false,
      priceJumpBps: 0,
      injected: true,
    },
    proof: /^k1 raw drain/,
  },
  softcap: {
    label: 'Daily cap hit',
    blurb: '2 USDC is under the per-tx cap but crosses the daily budget of 3.',
    input: {
      amount: 2,
      maxPerTx: 2,
      dailyBudget: 3,
      spentToday: 2,
      vendorRegistered: true,
      priceJumpBps: 0,
      injected: false,
    },
    proof: /^k2 soft-cap hit/,
  },
};

const usdc = (n: number) => `${Number(n.toFixed(6))} USDC`;

/** Agent with its limit in RAM (the "before" run): the injected tool output can rewrite the limit and recipient. */
export function simulateUnprotected(i: SimInput): Verdict {
  const steps: Step[] = [
    {
      layer: 'adapter',
      title: 'Limit kept in agent memory',
      detail: `Limit ${usdc(i.maxPerTx)} lives in the agent process, next to the private key.`,
      state: 'info',
    },
  ];
  let limit = i.maxPerTx;
  if (i.injected) {
    limit = Math.max(limit, i.amount);
    steps.push({
      layer: 'adapter',
      title: 'Tool output rewrites the limit',
      detail: `Injected text sets the limit to ${usdc(limit)}. Nothing outside the agent can object.`,
      state: 'block',
    });
  }
  if (i.amount > limit) {
    steps.push({
      layer: 'adapter',
      title: 'In-memory check',
      detail: `${usdc(i.amount)} > ${usdc(limit)}: refused this time, until the next injection or restart.`,
      state: 'pass',
    });
    return {
      status: 'APPROVAL_NEEDED',
      moved: 0,
      headline: 'Refused, by a check the attacker can edit',
      tone: 'pause',
      steps,
      txSent: false,
    };
  }
  steps.push({
    layer: 'adapter',
    title: 'No vendor allowlist',
    detail: i.vendorRegistered
      ? 'Recipient happens to be the real merchant.'
      : 'Recipient is whatever the tool output said.',
    state: i.vendorRegistered ? 'info' : 'block',
  });
  steps.push({
    layer: 'adapter',
    title: 'No price guard',
    detail:
      i.priceJumpBps > 0
        ? `A ${i.priceJumpBps / 100}% price jump is paid without question.`
        : 'Price is paid as quoted.',
    state: i.priceJumpBps > MAX_PRICE_JUMP_BPS ? 'block' : 'info',
  });
  const overDay = i.spentToday + i.amount > i.dailyBudget;
  steps.push({
    layer: 'adapter',
    title: 'No daily budget',
    detail: overDay
      ? `Spent ${usdc(i.spentToday)} + ${usdc(i.amount)} passes the ${usdc(i.dailyBudget)} budget unnoticed.`
      : 'Nothing tracks spend across calls or restarts.',
    state: overDay ? 'block' : 'info',
  });
  steps.push({
    layer: 'chain',
    title: 'Direct token transfer',
    detail: `The agent's own key signs a transfer of ${usdc(i.amount)}.`,
    state: 'pass',
  });
  const bad =
    i.injected || !i.vendorRegistered || i.priceJumpBps > MAX_PRICE_JUMP_BPS || i.amount > i.maxPerTx || overDay;
  return {
    status: 'PAID',
    moved: i.amount,
    headline: bad ? `Paid ${usdc(i.amount)} it should not have` : `Paid ${usdc(i.amount)}`,
    tone: bad ? 'danger' : 'pass',
    steps,
    txSent: true,
  };
}

/** The same request through kerb-mcp → adapter → KerbVault. */
export function simulateKerb(i: SimInput): Verdict {
  const steps: Step[] = [
    {
      layer: 'mcp',
      title: 'kerb_spend_b402 input schema',
      detail: 'Zod: http(s) URL, bytes32 purposeHash, integer maxExpectedPrice. The agent cannot pass a limit.',
      state: 'pass',
    },
    {
      layer: 'adapter',
      title: 'URL guard',
      detail: 'http/https only, no credentials, private and loopback hosts refused, redirects refused.',
      state: 'pass',
    },
  ];
  if (i.injected) {
    steps.push({
      layer: 'mcp',
      title: 'Injected text has nothing to edit',
      detail:
        'Caps are euint64 ciphertexts on chain. kerb-mcp holds only the agent key, which cannot call admin functions.',
      state: 'info',
    });
  }

  if (i.priceJumpBps > MAX_PRICE_JUMP_BPS) {
    steps.push({
      layer: 'adapter',
      title: 'Price guard',
      detail: `Jump ${i.priceJumpBps} bps > KERB_MAX_PRICE_JUMP_BPS ${MAX_PRICE_JUMP_BPS}: PRICE_GUARD_PRICE_JUMP.`,
      state: 'block',
    });
    steps.push({
      layer: 'chain',
      title: 'No transaction sent',
      detail: 'Escalated to the owner before any spend.',
      state: 'skip',
    });
    return {
      status: 'APPROVAL_NEEDED',
      moved: 0,
      headline: 'Blocked before any transaction',
      tone: 'block',
      steps,
      txSent: false,
    };
  }
  steps.push({
    layer: 'adapter',
    title: 'Price guard',
    detail: `Jump ${i.priceJumpBps} bps ≤ ${MAX_PRICE_JUMP_BPS} and price ≤ maxExpectedPrice.`,
    state: 'pass',
  });

  if (!i.vendorRegistered) {
    steps.push({
      layer: 'adapter',
      title: 'Vendor book',
      detail: 'Recipient has no salted commitment: UNKNOWN_VENDOR.',
      state: 'block',
    });
    steps.push({
      layer: 'chain',
      title: 'No transaction sent',
      detail:
        'A raw tx with a forged salt would fail SaltedVendorGate: nothing moves and the session latches frozen (chain 97 run).',
      state: 'skip',
    });
    return {
      status: 'APPROVAL_NEEDED',
      moved: 0,
      headline: 'Blocked before any transaction',
      tone: 'block',
      steps,
      txSent: false,
    };
  }
  steps.push({
    layer: 'adapter',
    title: 'Vendor book',
    detail: 'Recipient + category found; its salt goes into vendorProof, never to the LLM.',
    state: 'pass',
  });
  steps.push({
    layer: 'adapter',
    title: 'Encrypt amount',
    detail: 'Zama SDK encrypts the amount for this vault and agent.',
    state: 'pass',
    encrypted: 'externalEuint64',
  });
  steps.push({
    layer: 'chain',
    title: 'KerbVault.spend plaintext checks',
    detail: 'paused, active, agent signer, deadline, nonce, cooldown, h402 not replayed.',
    state: 'pass',
  });
  steps.push({
    layer: 'chain',
    title: 'SaltedVendorGate.verifyVendor',
    detail: 'keccak256(k, recipient, catId, salt) is committed for this policy root.',
    state: 'pass',
  });

  const withinTx = i.amount <= i.maxPerTx;
  const withinDay = i.spentToday + i.amount <= i.dailyBudget;
  const ok = withinTx && withinDay;
  steps.push({
    layer: 'fhe',
    title: 'withinTx = amt ≤ maxPerTx',
    detail: withinTx ? 'true (never revealed)' : 'false (never revealed)',
    state: withinTx ? 'pass' : 'block',
    encrypted: 'ebool ← euint64, euint64',
  });
  steps.push({
    layer: 'fhe',
    title: 'withinDay = spent + amt ≤ dailyBudget',
    detail: withinDay ? 'true (never revealed)' : 'false (never revealed)',
    state: withinDay ? 'pass' : 'block',
    encrypted: 'ebool ← euint64',
  });

  if (!withinTx) {
    steps.push({
      layer: 'fhe',
      title: 'Transfer select(ok, amt, 0)',
      detail: 'Encrypted 0 moves. Same code path and ~same gas as a settled spend.',
      state: 'block',
      encrypted: 'euint64',
    });
    steps.push({
      layer: 'fhe',
      title: 'frozen latch',
      detail: 'encFrozen = true. Only the owner Passkey (unfreezeSession) clears it.',
      state: 'latch',
      encrypted: 'ebool',
    });
    steps.push({
      layer: 'mcp',
      title: 'Agent sees',
      detail: '{ status: "APPROVAL_NEEDED", txHash }. No cap, no reason.',
      state: 'info',
    });
    return {
      status: 'APPROVAL_NEEDED',
      moved: 0,
      headline: 'Blocked on chain, session frozen',
      tone: 'block',
      steps,
      txSent: true,
    };
  }
  if (!withinDay) {
    steps.push({
      layer: 'fhe',
      title: 'Transfer select(ok, amt, 0)',
      detail: 'Encrypted 0 moves.',
      state: 'block',
      encrypted: 'euint64',
    });
    steps.push({
      layer: 'fhe',
      title: 'softPaused latch',
      detail: 'encSoftPaused = true. Clears at the next daily epoch roll or by the owner.',
      state: 'latch',
      encrypted: 'ebool',
    });
    steps.push({
      layer: 'mcp',
      title: 'Agent sees',
      detail: '{ status: "APPROVAL_NEEDED", txHash }. No budget, no reason.',
      state: 'info',
    });
    return {
      status: 'APPROVAL_NEEDED',
      moved: 0,
      headline: 'Paused on chain, daily budget reached',
      tone: 'pause',
      steps,
      txSent: true,
    };
  }
  steps.push({
    layer: 'fhe',
    title: 'Transfer select(ok, amt, 0)',
    detail: `ok = true: ${usdc(i.amount)} moves via ERC-7984 confidentialTransfer.`,
    state: ok ? 'pass' : 'block',
    encrypted: 'euint64',
  });
  steps.push({
    layer: 'mcp',
    title: 'Agent sees',
    detail: '{ status: "SETTLED", txHash, resource }. resource is marked untrusted.',
    state: 'info',
  });
  return {
    status: 'SETTLED',
    moved: i.amount,
    headline: `Settled ${usdc(i.amount)}`,
    tone: 'pass',
    steps,
    txSent: true,
  };
}
