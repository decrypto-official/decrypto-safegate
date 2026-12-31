# Update log

Newest first: what changed, which scores moved, what was not done. Rules for entries are in [CONTRIBUTING.md](CONTRIBUTING.md) §2. The methodology's own version, currently 0.5.1, is explained in [METHODOLOGY.md](METHODOLOGY.md).

Entries before 0.8.0 were condensed on 2026-12-31. The [full original text](https://github.com/decrypto-official/decrypto-safegate/blob/ae2e9b5aec1e9d4ab825c40b32daa63e89d2bcfd/UPDATE.md) stays in git.

---

## 0.11.1, 2026-12-31

- **Many tokens from 2017 and earlier are read properly, and fast.** Their contracts refuse an unknown function in an old way that we took for a network failure. BAT took 41 seconds and showed 2 of 7 powers; now it takes 2 seconds and shows all 7.
- **MiniMe and Bancor tokens show what their controller can do**: create and destroy tokens, and halt transfers. SNT, LDO and BNT are among them. We knew none of those functions, and told readers of LDO that nobody could do that.

Of the 147 Ethereum tokens in `docs/samples/code-scan-147-2026-12.json`, three change. DENT goes from 3 to 6 of 7 powers read and CVC from 2 to 6. LDO shows four control functions, and its verdict goes from "No major red flags" to "Be careful". The benchmark is unchanged at 20 on 38 coins.

**Not done:** nothing reads who the controller of a MiniMe token is, so one that gave up control would still get the warning.

---

## 0.11.0, 2026-12-31. Methodology 0.5.1

Some tokens keep their code in another contract. When we did not follow them there, we scanned the wrong contract and said "We found nobody who can create, freeze, block or tax it".

- **We follow four more kinds**: minimal clones, beacons, and contracts that name the code they use through `implementation()`, such as stETH, or `erc20Impl()`, such as GUSD.
- **When we cannot find the token's own code**, the scan counts as failed and the verdict is "Not enough data" at best.
- **`stop()` and `confirmPrint()`** are now recognised as control functions.
- **A failed test sale** is always stated, also when it may have happened in a side pool. For a token under 30 days old it is always "High risk".

Of 147 Ethereum tokens, 9 read differently (`docs/samples/code-scan-147-2026-12.json`):

| Token | What we had missed |
|---|---|
| GUSD, stETH, cDAI | the code can be replaced: control 0 to 22. GUSD can also print tokens, and stETH can stop transfers |
| TUSD | an owner, minting and a blacklist: control 22 to 44 |
| dmt-nat, Wormhole SOL | minting |
| scrvUSD | the name can be changed |
| MKR | transfers can be stopped |
| yvUSDC | nothing: its name cannot be changed, which we could not tell before |

GUSD's verdict goes from "High risk" to "Not enough data", because its money is in a Curve pool we cannot test. The benchmark is unchanged at 20 on 38 coins.

**Not done:** a token that hands its work to another contract under a name we do not know still reads as a plain token. Verdicts on nearly empty older tokens can differ between two readings, because GeckoTerminal often refuses to answer.

---

## 0.10.0, 2026-12-31. Methodology 0.5.0

We called some tokens empty whose money was in a Uniswap v4 pool, which we did not read.

- **Uniswap v4 is read**, pools with hooks included. On 16 real pools our size is 0.90 to 1.00 of DexScreener's, counted the same way.
- **The test sale runs in the main pool, whatever it trades against.** It used to need WETH. A failure in what may be a side pool no longer counts against the token: stETH failed there and read "High risk".
- **The test sale is harder to cheat.** On v4 it copies a real sale step by step, and it comes from a new address each time. Ten ways to cheat are kept as live tests.
- **A token whose largest pool we cannot read** is judged on DexScreener's size for it, and is never better than "Not enough data". When DexScreener does not answer, neither is any other token on Ethereum. Before an established token is called empty, we ask whether a price site lists a larger pool that we could not value.
- **A pool that runs extra code** able to change fees or stop trades is "Be careful".
- **pump.fun launch curves are read** on Solana, so a token minutes old gets an answer.

| 218 tokens traded on 2026-12-31 | 0.9.1 | 0.10.0 |
|---|---|---|
| Not enough data | 91 | 22 |
| High risk | 75 | 133 |
| Be careful | 37 | 49 |
| No major red flags | 14 | 13 |

From "Not enough data", 66 brand-new or empty tokens became "High risk" and 9 "Be careful". From "High risk", 6 became "Be careful" and 2 "Not enough data". Three "Be careful" and one "No major red flags" became "Not enough data", because their largest pool is one we cannot read. One address was refused both times. Every token, and the 16 pool sizes, are in `docs/samples/verdict-218-2026-12.json`. The benchmark is unchanged at 20 on 38 coins: none of its blocks is recent enough for v4.

**Not done:** Curve, Balancer and pools against other coins are not read. No benchmark covers v4 or Solana.

---

## 0.9.1, 2026-12-31

Documents only. No score, rule or behaviour changes.

- **The working rules are written down**, in [CONTRIBUTING.md](CONTRIBUTING.md): branch names (`YYYYMMDD-topic`), one pull request per piece of work, an independent check before merging, what each document is for. `CLAUDE.md` imports them, so every Claude session starts with them.
- Every document describes the present, and history lives only here. METHODOLOGY starts with the verdict, and its sections are renumbered. This file went from 87 KB to 9.
- A test fails when the versions in the documents and the code disagree, or when a link between documents is broken.

---

## 0.9.0, 2026-12-28

The dashboard, redesigned around the verdict. No rule, threshold, score or API field changed. Methodology 0.4.1, only because verdict sentences changed and `safegate verify` checks them word for word.

### Changed

- **The verdict comes first**, in words as well as colour, with every reason under it. On a phone both fit without scrolling. The seven powers, the scores and the fine print follow.
- **One search box.** The chain is read from the address, so there is nothing to pick.
- **A plain header replaces the sidebar and top bar**, and there is a light theme beside the dark one, following the system setting.
- **Four verdict sentences are plainer**, and "holders not checked" now comes last when it did not decide the verdict.
- On a phone, choosing a row in the registry or the pattern list now takes you to its detail. It used to open out of sight below the list.
- The Methodology page shows the verdict rules, read from the running code.

### Removed

- The radar chart, coverage ring and counting numbers. Every figure they showed is still on the page as text.

---

## 0.8.0, 2026-12-28

A verdict, and a test set that says how far to trust it. Methodology 0.4.0.

### Added

- **A verdict with every reason for it**: High risk, Be careful, No major red flags, or Not enough data. No level means safe, and when a check that decides was not made it never says "No major red flags". METHODOLOGY §2 has the rules.
- **Trading facts.** On Ethereum, read from chain state at one block: the main pool and its size, burned or locked shares, age, price over a week, hidden supply, and a simulated purchase and sale. On Solana, liquidity and age from DexScreener and holders from RugCheck.
- **`benchmark/`**, 38 Ethereum coins with documented outcomes, scored as they looked beforehand. `npm run benchmark` replays it offline.

### Which scores move

No axis, coverage figure or snapshot hash moves on any token: the verdict sits on top of them. `score.verdict` and `score.market` are new fields in the API, and older published scores still parse.

| 38 coins | Rug pulls that looked fine | Cost |
|---|---|---|
| 0.7.2, by the colour of the worst axis | 13 of 13 | 160 |
| 0.8.0 | 0 of 13 | 20 |

On the 14 coins held out from tuning: 60 before, 8 after.

### Not done

Solana has no benchmark, because no free service answers for its past state. Holder concentration is not read on Ethereum.

---

## 0.7.2, 2026-12-28

- Replaced the only fallback Ethereum endpoint, which had started refusing `eth_call`. An endpoint that fails is now tried last.
- `npm test` no longer rewrites `DISCLOSURE.md`, and the packaged `safegate` command points at a file that exists.
- `npm audit` reports nothing, down from 9 and 7 findings. Node 22.12 is the minimum.
- Tests cover the lookup endpoint and the result page.

No score rule changed.

## 0.7.1, 2026-09-17

- A throttled read could count as "this code cannot be replaced", and a forwarding contract could be read as having no metadata setter. Both gave a false clean reading. Both now read `UNKNOWN`.

No score moves on 77 tokens re-scored on 2026-12-28.

## 0.7.0, 2026-09-15

- The list of functions that can rename a token grew from 8 to 54, after `npm run sweep`, new in this version, found live tokens that read as unable to change their name and could. The rounds are in `docs/samples/metadata-sweep-2026-09.json`.

| Tokens, of 77 re-scored on 2026-12-28 | 0.6.0 | 0.7.0 |
|---|---|---|
| MKR, OUTBURN, OFC, PANDORA, ROBO, IMD, DAO | transparency 0, 7/7 | transparency n/a, 6/7, setter named as a gap |
| the other 70 | unchanged | unchanged |

## 0.6.0, 2026-09-14. Methodology 0.3.0

- Metadata mutability is read on Ethereum: as a balance computed from a factor (`meta-scaled-balance`, `meta-share-balance`), or as absent where fixed bytecode dispatches no known setter.

| Tokens, 52 Ethereum and 9 Solana | 0.5.1 | 0.6.0 |
|---|---|---|
| 48 Ethereum | transparency n/a, 6/7 | transparency 0, 7/7 |
| AAVE, USDC, H, PRD | transparency n/a, 6/7 | unchanged |
| all 9 Solana | unchanged | unchanged |

Outside that set, AMPL and stETH now read transparency 100. No control or exit value moves.

## 0.5.1, 2026-09-06

- A pattern that could never fire (`capability-absent` with `call-success`) is refused at load. Wording and layout fixes. No score moves.

## 0.5.0, 2026-09-06

Measured on 40 launch-week tokens, `docs/samples/launch-week-2026-09.json`.

- Every reading says how it resolved: answered, missing or unavailable. A renounced owner is told apart from a contract with no owner function.
- 13 of the 17 reported gaps were noise and are gone. The launchpad template's fee, limit and trading switches are recognised. `freeze-blacklisted` reads the one live blacklist that had been missed.

| Tokens | 0.4.0, control and exit | 0.5.0 |
|---|---|---|
| KITE | 22 and 58 | 50 and 58, freeze present |
| the other 39 | | values unchanged; gap lists changed on 13 |

## 0.4.2, 2026-09-06

- `safegate verify <score.json>` recomputes a published score from its own contents.

## 0.4.1, 2026-09-06

- Dashboard only: hover and focus states, animated figures, live counts.

## 0.4.0, 2026-09-06

- `mint-master-minter` reads USDC's mint authority on Ethereum. It was a reported gap. No value moves.

## 0.3.0, 2026-09-06

- The gap scan follows a proxy to its implementation. `fee-tether-basis-points` reads Tether's fee switch.
- USDT on Ethereum moves from exit 0 to 42. Every Ethereum token goes from 5/7 to 6/7 coverage. Nothing else moves.

## 0.2.0, 2026-09-06. Methodology 0.2.0

- Every power counts towards coverage on every chain. One that no pattern reads is `UNKNOWN`.
- Wallets, empty addresses and holder accounts are refused. They used to score a perfect 0.
- A throttled endpoint no longer reads as "checked, not there". Empty return data no longer reads as "the function exists". `admin-accesscontrol` can fire. Solana metadata is read.
- Freeze authority is read on Ethereum. `DISCLOSURE.md` is generated. Live tests are opt-in and run nightly.

| Token | 0.1.8, control / transparency / exit | 0.2.0 | Coverage |
|---|---|---|---|
| AAVE, CRV, MKR | 31, 38, 31 / n/a / 0 | 22, 28, 22 / n/a / 0 | 4/4 to 5/7 |
| WETH | 0 / n/a / 100 | 0 / n/a / 0 | 4/4 to 5/7 |
| the other 8 Ethereum tokens | 0 / n/a / 0 | unchanged | 4/4 to 5/7 |
| 8 legacy Solana tokens | 0 / n/a / n/a | 0 / 100 / 0 | 2/3 to 7/7 |
| PYUSD | 44 / 100 / 100 | unchanged | 7/7 |

## 0.1.0 to 0.1.8, 2026-07-26 to 2026-09-02

- **0.1.8** Token-2022 is read one extension at a time. PYUSD's permanent delegate, which can move any holder's balance, had been invisible. PYUSD joins the registry. The other 8 Solana tokens go from exit 0 to n/a, and from 3/4 to 2/3 coverage: that 0 had never been checked.
- **0.1.7** The guide page.
- **0.1.6** Accessibility and contrast fixes in the dashboard.
- **0.1.5** `admin-dsauth`, `mint-oz-mintable` and `mint-capped-schedule`, for the gaps the census found.
- **0.1.4** Privileged functions no pattern reads are reported as `dictionaryGaps`. The score shape is a published contract.
- **0.1.3** An axis with nothing resolved says `assessed: false`, not 0.
- **0.1.2, 0.1.1** The deployed site had no patterns or registry and served empty scores as clean. Missing data now fails loudly, and the build checks it was bundled.
- **0.1.0** First version: three axes, 14 patterns, 20 registry entries, CLI and dashboard. It recorded two readings that naive tools get wrong: USDC on Ethereum is upgradeable, through an older slot, and UNI has a live mint authority although `owner()` reverts.
