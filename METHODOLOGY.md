# Methodology

**Version 0.5.1.** Every score names the version it was computed under. This document exists so that a stranger can recompute any Safegate result by hand, disagree with it precisely, and be right.

A report has two layers. The **verdict** (§2) answers "should I worry?" with reasons. The **three axes** (§3 to §7) underneath it measure what the token's code allows. Neither predicts anything, and nothing in either means safe.

## 1. Two rules

- **Absence is never safety.** What we could not check never counts as good news.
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
| Money in the main pool, ours or a price site's figure, whichever is larger | under $10,000 | under $100,000 |
| New and small pool | under 30 days old and under $500,000 | |
| Age | | under 180 days |
| Hidden supply (Ethereum) | the pool holds more than 101% of the reported total supply | |
| Pool shares burned or in a known locker (Uniswap v2) | | under 80%, while under 180 days old |
| Ten largest holders, pools left out (Solana) | 80% or more | 50% or more |
| Price over 7 days (Ethereum) | | doubled, or halved |
| Code attached to the main pool (Uniswap v4 hooks) | | it can change fees or stop trades |
| Powers on the control and exit axes | | any that is `PRESENT`, or a `dictionaryGaps` entry |

**Checks that decide.** If one of these is missing and nothing is high risk, the level is `unknown`: finding a pool, its size, its age, every control and exit capability, and a finished code scan. On Ethereum also the test sale, the hidden-supply check, DexScreener's list of pools, and being able to read the main pool ourselves. Unread holder concentration is listed but does not decide. It is never read on Ethereum. Nor does an unread 7-day price. Two checks are left out without a word when there is nothing to read: pool shares on Uniswap v3 and v4, and the 7-day price of a younger pool.

**The main pool** is the one with the most money. On Ethereum we read Uniswap v2, v3 and v4 pools against ETH, WETH, USDC, USDT and DAI. DexScreener lists the rest, with a size, so that a token whose money is elsewhere is not called empty. A size counts only when the other coin is ETH, SOL, or one of the large stablecoins and wrapped coins named in `src/sources/dexscreener.ts`: anyone can pair a token with millions of a coin they made up. A pool against any other coin has no figure we trust. When the largest pool is one we cannot read, its size can still make the level `high`, but never better than `unknown`.

**Before we call a token empty** we ask whether DexScreener, or GeckoTerminal on Ethereum, lists a pool of $10,000 or more that we could not value. If one does, the level is `unknown`, unless the token is under 30 days old, or was first listed less than 30 days ago: listing a pool full of nothing is free. GeckoTerminal often refuses to answer. Then a token older than 180 days is `unknown` too, and a younger one is `high`.

**The pool figure counts only the other side**, doubled. A token's own side is priced by the token, so a dead coin can show millions of dollars of itself. On Uniswap v4 every pool shares one contract, so there is no balance to look up. There we ask what the pool would pay out for selling into it until the price has fallen a hundredfold.

**Age** is that of the oldest pool that holds at least $1,000 now, among our four largest and those DexScreener lists. The main pool counts whatever it holds. Trading in a pool we cannot value is not seen, so the real age can be higher, and the sentence says "at least" or "only".

A failed test sale, or a loss of 30% or more, makes the level `unknown` and not `high` when it may have happened in a side pool, which can fail for reasons of its own. That is when DexScreener does not answer, or when our pools hold under $10,000 and a larger one exists or may exist. For a token under 30 days old it stays `high`.

**The test trade** runs inside one read-only `eth_call`. The node is asked to imagine our code at an empty address, buy 0.01 ETH or $30 of the token in its main pool, and sell it again. Nothing is sent. The code is `src/sources/trade-probe.sol` for pools against WETH, and `src/sources/unlock-probe.sol` for the rest. On v4 it copies a real sale: through the address of Uniswap's router, for a stranger who asks for the trade and holds the tokens, swapping first and paying second. It fails if anyone is left owing the exchange. A sale that works for us today can still be blocked for you tomorrow.

`metadata-mutability` is left out of the verdict, because every Solana token in the registry has it.

The thresholds are round numbers, measured on coins with known outcomes in [benchmark/](benchmark/README.md).

## 3. Signals

The axes are built from seven capabilities. Each gets one state:

| State | Meaning |
|---|---|
| `PRESENT` | The capability exists and nothing on record justifies it. |
| `EXPECTED` | It exists, and a reviewed registry entry justifies it for this exact address. |
| `ABSENT` | We looked where we know to look, and did not find it. |
| `UNKNOWN` | We could not determine it, or no pattern reads it on this chain. |

Several patterns can look for one capability, and any hit wins. The usual proxy slot says USDC cannot be upgraded; an older slot says it can, and that is the truth.

## 4. Capabilities, axes and weights

Each capability counts towards one axis, the one where it does the most damage.

| Capability | Axis | Weight | Read on Ethereum from | Read on Solana from |
|---|---|---|---|---|
| `mint-authority` | control | 10 | `minter()`, MintableToken, capped schedule, Circle's `masterMinter()` | mint authority |
| `freeze-authority` | control | 10 | three spellings of the blacklist getter | freeze authority |
| `admin-authority` | control | 8 | Ownable, DSAuth, AccessControl, timelock, proxy admin | Token-2022 confidential transfer authority |
| `upgradeability` | control | 8 | proxy slots, UUPS, `implementation()` | Token-2022 mint close authority |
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

All seven capabilities are applicable to every token on every chain. Below 60% coverage, a warning is added to the limitations.

## 6. Reading a capability

**A pattern** says where to look on one contract shape: a storage slot, a function, an account field, or a Token-2022 extension. It declares what counts as a hit. With `non-empty-value` the returned value decides: `owner()` returning zero means renounced, and a fee of 0 means no fee. With `call-success` the function existing decides: `paused()` returning false still proves there is a pause switch.

**Empty return data is not an answer.** Some contracts answer every function with nothing, WETH9 among them. That reads as "function not present".

**Every reading says how it resolved**, in `read`: `answered`, `missing` (this contract does not have that function, slot or extension) or `unavailable` (the read failed).

**Two absences are read without a pattern finding anything:**

- **Solana, legacy Token program.** A capability that only exists as a Token-2022 extension is `ABSENT`. The program has no mechanism for it. This is proof.
- **Ethereum, `metadata-mutability` only.** It is `ABSENT` when the code cannot be replaced and contains none of the functions we know that change a name, symbol or balance factor. This is weaker: the code is fully listed, but our list of such functions can be incomplete. `npm run sweep` re-measures it. The answer is `UNKNOWN` when the code can be replaced, when part of it could not be read, when it has none of a token's own functions (so the real code is somewhere else), or when it does contain such a function, which is then listed as a gap.

## 7. Functions no pattern reads: `dictionaryGaps` and `gapScan`

A contract can have a privileged function we do not know how to read. On Ethereum we list every function in its bytecode and compare them with a table of privileged ones. When the code is somewhere else we follow it: through the EIP-1967 and zeppelinos slots, a beacon, an `implementation()` or `erc20Impl()` function, or the address written into a minimal clone. A contract counts as a clone only when its code can do nothing but forward to that one address. If none of the code we end up with has both `transfer` and `balanceOf`, the scan counts as failed, because we scanned a forwarder and not the token. So does a scan that cannot see `totalSupply` in a token that answers it. On Solana we compare the mint's extension list. What no pattern accounts for is published as `dictionaryGaps`.

**This is reported and never scored** on the axes: knowing a function exists is not knowing who may use it. It does ask for caution in the verdict.

A function is not listed when the same power was already found another way. Nor is a setter whose getter answered "nobody": after `owner()` answers zero, `transferOwnership` cannot be called again.

`gapScan` says whether the scan `ran`, `failed`, or was `not-applicable`. An empty list only reassures when it says `ran`.

## 8. The registry

A table keyed on the exact address, not a classifier. An entry records that a named capability is normal for that issuer, with evidence, a justification, what limits the power, who approved it, and an expiry date. After `reviewDue` it stops counting.

Guessing a token's type would be gamed at once: name a token "USD Yield Vault" and inherit a pardon for minting and freezing. An address cannot be faked. An entry never says a token is safe.

## 9. Sources

The three axes rest only on our own readings from public nodes, on both chains.

So do the verdict's trading facts on Ethereum: pools, burned or locked shares, age and the test trade. DexScreener adds three things there: which Uniswap v4 pools exist, the size of pools we cannot read (`largestUnreadPoolUsd`), and the age of a token that is older elsewhere. GeckoTerminal only says whether a larger pool exists, when a token would otherwise be called empty. On Solana, liquidity and age come from DexScreener and holders from RugCheck. The exception is pump.fun's launch curve, where most new tokens start, which we read ourselves. `market.sources` says which on every score. When one is down, its figures are null.

`disagreements` is reserved for cross-checking a reading against a third party. Nothing fills it yet. `incident` is the literal `insufficient-data`: we do not read transaction history, and a 0 there would look like a clean record.

## 10. Reproducibility

`src/scoring/` is pure: no network, files, clock or randomness. The same input and version give byte-identical output.

`inputSnapshotHash` can be recomputed from the observations in the score: every on-chain one as `[capability, patternId or null, value]`, sorted by capability then pattern id, serialised as JSON, SHA-256, then `sha256:` and the first 32 hex characters. An observation without a `value` is written as `"unavailable"`, whatever its `read` says. Trading facts are not in it, because they change every minute.

`safegate verify <score.json>` checks the hash, the verdict, the axes, the coverage and the limitations from the file alone. Across methodology versions it checks only the hash. `--live` reads the chain again and lists what changed.

## 11. Versions

What moved in each is in [UPDATE.md](UPDATE.md). How to change this document is in [CONTRIBUTING.md](CONTRIBUTING.md) §4.

- **0.5.1** (2026-12-31). A failed sale in what may be a side pool is stated in the verdict, and held against tokens under 30 days old.
- **0.5.0** (2026-12-31). The verdict judges the largest pool, wherever it is, and reads Uniswap v4.
- **0.4.1** (2026-12-28). Verdict sentences reworded. No rule changed.
- **0.4.0** (2026-12-28). The verdict.
- **0.3.0** (2026-09-14). `metadata-mutability` is read on Ethereum.
- **0.2.0** (2026-09-06). Every capability is applicable on every chain.
- **0.1.0** (2026-07-26). First version.
