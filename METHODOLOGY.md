# Methodology

**Version 0.4.1.** Every score names the version it was computed under. This document exists so that a stranger can recompute any Safegate result by hand, disagree with it precisely, and be right.

A report has two layers. The **verdict** (§2) answers "should I worry?" with reasons. The **three axes** (§3 to §7) underneath it measure what the token's code allows. Neither predicts anything, and nothing in either means safe.

## 1. Two rules

- **Absence is never safety.** What we could not check is `UNKNOWN`. It is shown, and it never counts as good news.
- **No bare score.** The verdict comes with its reasons, and an axis with its coverage, in the page, the API and the CLI.

## 2. The verdict

One level, and every reason for it. `src/scoring/verdict.ts` is the whole rule set. **The worst finding wins:** good news never cancels bad news. Checked in this order:

| Level | Shown as | When |
|---|---|---|
| `high` | High risk | Any high-risk finding below |
| `unknown` | Not enough data | A check that decides could not be made |
| `caution` | Be careful | Any caution finding below |
| `low` | No major red flags | Every check that decides was made, and found nothing |

| Check | High risk | Caution |
|---|---|---|
| Test purchase and sale (Ethereum) | the sale fails, or 30% or more is lost | 5% or more is lost |
| Money in the main pool | under $10,000 | under $100,000 |
| New and small pool | under 30 days old and under $500,000 | |
| Age | | under 180 days |
| Hidden supply (Ethereum) | the pool holds more than the reported total supply | |
| Pool shares burned or in a known locker (Uniswap v2) | | under 80%, while under 180 days old |
| Ten largest holders, pools left out (Solana) | 80% or more | 50% or more |
| Price over 7 days (Ethereum) | | doubled, or halved |
| Powers on the control and exit axes | | any that is `PRESENT`, or a `dictionaryGaps` entry |

**Checks that decide.** If one of these is missing and nothing is high risk, the level is `unknown`: finding a pool, its size, its age, every control and exit capability, and a finished code scan. On Ethereum also the test sale and the hidden-supply check. Two unread checks are listed but do not decide: holder concentration, which is never read on Ethereum, and pool shares on Uniswap v3.

**The pool figure counts only the other side**, doubled. A token's own side is priced by the token, so a dead coin can show millions of dollars of itself.

**The test trade** runs inside one read-only `eth_call`. The node is asked to imagine our code and some ETH at an empty address, buy 0.01 ETH of the token there and sell it again. Nothing is sent. The code is `src/sources/trade-probe.sol`.

`metadata-mutability` is left out of the verdict, because every Solana token in the registry has it.

The thresholds are round numbers, measured on coins with known outcomes in [benchmark/](benchmark/README.md).

## 3. Signals

The axes are built from seven capabilities. Each gets one state:

| State | Meaning |
|---|---|
| `PRESENT` | The capability exists and nothing on record justifies it. |
| `EXPECTED` | It exists, and a reviewed registry entry justifies it for this exact address. |
| `ABSENT` | We looked, and it is not there. |
| `UNKNOWN` | We could not determine it, or no pattern reads it on this chain. |

Several patterns can look for one capability, and any hit wins. The usual proxy slot says USDC cannot be upgraded; an older slot says it can, and that is the truth.

## 4. Capabilities, axes and weights

Each capability counts towards one axis, the one where it does the most damage.

| Capability | Axis | Weight | Read on Ethereum from | Read on Solana from |
|---|---|---|---|---|
| `mint-authority` | control | 10 | `minter()`, MintableToken, capped schedule, Circle's `masterMinter()` | mint authority |
| `freeze-authority` | control | 10 | three spellings of the blacklist getter | freeze authority |
| `admin-authority` | control | 8 | Ownable, DSAuth, AccessControl, timelock, proxy admin | Token-2022 confidential transfer authority |
| `upgradeability` | control | 8 | proxy slots, UUPS | Token-2022 mint close authority |
| `transfer-restriction` | exit | 7 | pausable | Token-2022 permanent delegate, transfer hook |
| `fee-control` | exit | 5 | Tether's fee switch, launchpad fee totals | Token-2022 transfer fee |
| `metadata-mutability` | transparency | 1 | balances computed from a factor; absence, see §6 | Metaplex update authority, Token-2022 metadata |

A weight only matters against the others on the same axis. `metadata-mutability` is alone on transparency, so its weight of 1 does not soften it: that axis reads 100 when the name can be changed, 0 when it cannot, and n/a when we could not tell.

## 5. Axis value and coverage

```
axis     = round(100 * sum(weight of PRESENT) / sum(weight of RESOLVED))
RESOLVED = PRESENT + EXPECTED + ABSENT
coverage = resolved signals / applicable signals
```

Higher is worse. `UNKNOWN` is in neither half of the axis, and lowers coverage instead. `EXPECTED` counts below the line and not above it: the capability is real, and the registry says why it is there. An axis with nothing resolved says `assessed: false` and shows as n/a, never as 0.

All seven capabilities are applicable to every token on every chain. Below 60% coverage, a warning is put first in the limitations.

## 6. Reading a capability

**A pattern** says where to look on one contract shape: a storage slot, a function, an account field, or a Token-2022 extension. It declares what counts as a hit. With `non-empty-value` the returned value decides: `owner()` returning zero means renounced. With `call-success` the function existing decides: `paused()` returning false still proves there is a pause switch.

**Empty return data is not an answer.** Some contracts answer every function with nothing, WETH9 among them. That reads as "function not present".

**Every reading says how it resolved**, in `read`: `answered`, `missing` (this contract does not have that function, slot or extension) or `unavailable` (the read failed).

**Two absences are read without a pattern finding anything:**

- **Solana, legacy Token program.** A capability that only exists as a Token-2022 extension is `ABSENT`. The program has no mechanism for it. This is proof.
- **Ethereum, `metadata-mutability` only.** It is `ABSENT` when the code cannot be replaced and contains none of the functions we know that change a name, symbol or balance factor. This is weaker: the code is fully listed, but our list of such functions can be incomplete. `npm run sweep` re-measures it. Where the code can be replaced, or part of it could not be read, the answer is `UNKNOWN`.

## 7. Functions no pattern reads: `dictionaryGaps` and `gapScan`

A contract can have a privileged function we do not know how to read. On Ethereum we list every function in its bytecode, and in the implementation behind a proxy, and compare them with a table of privileged ones. A beacon proxy is not followed. On Solana we compare the mint's extension list. What no pattern accounts for is published as `dictionaryGaps`.

**This is reported and never scored** on the axes: knowing a function exists is not knowing who may use it. It does ask for caution in the verdict.

A setter whose getter answered "nobody" is explained and not listed: after `owner()` answers zero, `transferOwnership` cannot be called again.

`gapScan` says whether the scan `ran`, `failed`, or was `not-applicable`. An empty list only reassures when it says `ran`.

## 8. The registry

A table keyed on the exact address, not a classifier. An entry records that a named capability is normal for that issuer, with evidence, a justification, what limits the power, who approved it, and an expiry date. After `reviewDue` it stops counting.

Guessing a token's type would be gamed at once: name a token "USD Yield Vault" and inherit a pardon for minting and freezing. An address cannot be faked. An entry never says a token is safe.

## 9. Sources

The three axes rest only on our own readings from public nodes, on both chains.

So do the verdict's trading facts on Ethereum: pools, burned or locked shares, age and the test trade, from chain state at one block. On Solana, liquidity and age come from DexScreener and holders from RugCheck. `market.sources` says which on every score. When one is down, its figures are null, and the verdict treats null as unknown.

`disagreements` is reserved for cross-checking a reading against a third party. Nothing fills it yet. `incident` is the literal `insufficient-data`: we do not read transaction history, and a 0 there would look like a clean record.

## 10. Reproducibility

`src/scoring/` is pure: no network, files, clock or randomness. The same input and version give byte-identical output.

`inputSnapshotHash` can be recomputed from the observations in the score: every on-chain one as `[capability, patternId or null, value]`, with a failed read as `"unavailable"`, sorted by capability then pattern id, serialised as JSON, SHA-256, first 32 hex characters. Trading facts are not in it, because they change every minute.

`safegate verify <score.json>` checks the hash, the verdict, the axes, the coverage and the limitations from the file alone. Across methodology versions it checks only the hash. `--live` reads the chain again and lists what changed.

## 11. Versions

What moved in each is in [UPDATE.md](UPDATE.md). How to change this document is in [CONTRIBUTING.md](CONTRIBUTING.md) §4.

- **0.4.1** (2026-12-28). Verdict sentences reworded. No rule changed.
- **0.4.0** (2026-12-28). The verdict.
- **0.3.0** (2026-09-14). `metadata-mutability` is read on Ethereum.
- **0.2.0** (2026-09-06). Every capability is applicable on every chain.
- **0.1.0** (2026-07-26). First version.
