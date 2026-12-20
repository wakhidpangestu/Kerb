# Paper revision checklist (paper / assumptions vs live chain 97)

Live source: `deployments/bsc-testnet-proof.json` and `docs/TESTNET_BENCHMARKS.md` (run of 2026-12-17, third complete run). Mock source: `docs/PHASE1_CHECKPOINT.md` / `test/05-gas-symmetry`. Tick each box once the paper text is changed.

## Numbers to replace

| # | Topic | Earlier claim / assumption | Live chain 97 measurement | Paper action |
|---|---|---|---|---|
| 1 | Gas symmetry of `spend` | "Constant gas regardless of outcome." The cleartext mock showed a ~80k spread (79,624). | Frozen 1,171,868 vs settled 1,169,844: **~2k delta** (2,024). Soft cap 1,171,844. | - [ ] Replace "constant" with "near-constant (~2k gas delta, ~0.17%)". Note that the mock spread is an artifact of CleartextDB storage. |
| 2 | Vendor-gate-false path | Implied same cost as other paths | 185,436 gas (early exit, no FHE settlement) | - [ ] State that this branch is plaintext and public by design (anyone can replay the allowlist check), so its cost difference reveals nothing private. |
| 3 | Warm spend latency | Not measured | **12.7–15.5 s** end to end (adapter → tx → merchant decrypt-verify) | - [ ] Add a latency table. |
| 4 | Tx confirmation | Not measured | **0.9–5.3 s** send → receipt | - [ ] Add. |
| 5 | Decrypt latency | Not measured | Merchant decrypt-verify 2.9–8.6 s; owner ebool decrypt 2.8–4.3 s | - [ ] Add. |
| 6 | Cold start | Not mentioned | **~178.6 s** for the first encrypt (key download); 4.2 s for the second. The first kerb-mcp spend in a fresh process took 142.5 s. | - [ ] Add a limitation and the warm-up mitigation. |
| 7 | HCU | ~1.54M HCU / ~1.07M depth (analytic) | **Not reported** by relayer or SDK. 27 FHE executor logs per spend (op count, not HCU). | - [ ] Label 1.54M as an analytic estimate. Never present it as measured. |
| 8 | Gas per spend | Not stated | ~1.17M gas (settled 1,169,844) | - [ ] Add. |
| 9 | Deploy cost | Not stated | Vault 2,410,043; verifier 1,015,075; gate 280,631 | - [ ] Add to the appendix. |
| 10 | Passkey verification | RIP-7212 precompile | Probe: `0x100` active, valid sig → `0x…01`, estimate 30,775 gas. Unfreeze tx 197,304 gas. | - [ ] Cite the probe and the tx. |

## Scope and wording changes

- [ ] MCP: exactly 2 live tools (`kerb_spend_b402`, `kerb_status`); `kerb_open_escrow` → ROADMAP.
- [ ] "Zero leakage" → "zero policy data in outputs. The status value itself is bounded feedback."
- [ ] `resource` field: ≤ 8 KB of UTF-8, untrusted merchant data.
- [ ] Adapter: single payment attempt, no retry with a new `h402`. URL/IP/redirect guard before paying.
- [ ] Owner watcher/API = self-hosted owner service. kerb-mcp holds the agent key only.
- [ ] Remove from the MVP claims (per the audit): W-OTS+, Noir, MicroVoucher, 7702/7710, MAD, zkTLS/Nym/Phala. Move them to future work.
- [ ] Deployed addresses and tx links (README table) in the evaluation section.
- [ ] Disclose that the Passkey in the evaluation was a software P-256 key in real WebAuthn format.

## Citations
Every external citation in the paper still needs its status checked. Mark any that cannot be opened and confirmed as **UNVERIFIED — CHECK MANUALLY**.

| Claim cited | Source | Status |
|---|---|---|
| Zama chain 97 contract addresses | Zama registry + SDK `bscTestnet` preset (agree) | Verified 2026-12-17 |
| cUSDCMock implementation `0xc2200ccd…6795` | Probe (proxy impl + selectors) | Verified 2026-12-17 |
| RIP-7212 on BSC testnet (Haber hardfork) | Probe call to `0x100` | Behaviour verified live; hardfork date UNVERIFIED — CHECK MANUALLY |
| HCU limits 20M / 5M depth | Probe of the HCULimit contract | Verified 2026-12-17 |
| Competitor claims (Coinbase Agentic Wallets, Menmo) | Paper text | UNVERIFIED — CHECK MANUALLY |
| All remaining paper references | Paper bibliography | UNVERIFIED — CHECK MANUALLY |
