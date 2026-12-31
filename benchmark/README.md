# Benchmark

38 real Ethereum coins with known outcomes, scored as they looked **before** the outcome. `npm run benchmark` replays the recorded evidence offline. `npm run benchmark -- --capture` reads all of it again from public archive nodes.

## Result, 2026-12-28

| | Rug pulls (13) | Faded hype (10) | Lasted (15) | Cost |
|---|---|---|---|---|
| Old reading (0.3.0) | **13 looked fine** | 9 looked fine, 1 caution | 12 looked fine, 3 caution | 160 |
| New verdict (0.4.0, unchanged in 0.5.1) | 11 high risk, 2 caution, **0 looked fine** | 10 caution | 14 caution, 1 low | 20 |

On the 14 held-out coins alone: 60 before, 8 after. They were scored once, after every rule and threshold was fixed.

The old version gave no verdict, so it is read the way its page painted it: the colour of its worst axis, red from 60, amber from 30, green below.

## Cost of a wrong answer

Set before the new logic was scored. Lower is better.

| Outcome | High risk | Be careful | Not enough data | No major red flags |
|---|---|---|---|---|
| Rug pull | 0 | 3 | 3 | **10** |
| Faded | 1 | 0 | 1 | 3 |
| Lasted | 4 | 1 | 2 | 0 |

## How the coins were chosen

- **Rug pulls.** Every Ethereum entry in the [dataset](https://github.com/Dianxiang111/Rug-Pull-Dataset) of [Sun et al. 2024](https://arxiv.org/abs/2403.16082) that links a public alert from a named security firm: 16. Four are left out because no pool with money in it was found (MIDGETS, PIPIPump) or because it had not emptied around the alert (COPE and CHEDDA). Compounder (CP3R) was added from press reports. Each is scored at the last sampled block before its pool emptied.
- **Faded and lasted.** 42 well-known tokens were listed first, then sorted by rule. Faded: the price is now 5% or less of what it was at the scored block, or under $10,000 is left in its pool. Lasted: the price is at least half, and at least 2.8 years have passed. Everything in between is left out, and so are four whose pool with WETH never held $100,000 (PSYOP, YAM, SOS, PSP). Each is scored 30 days after its pool first held $100,000.
- **Held out.** Within each group, coins are sorted by the SHA-256 of their address and every third one is held out.
- **No registry.** Its entries were written knowing which tokens survived.

`coins.json` has a source for every coin.

## What this does not show

- **Newness does most of the work.** Nine of the eleven high-risk calls rest on the pool being under 30 days old and holding under $500,000. The other two failed a test sale. The base rate supports the rule: [one study](https://arxiv.org/abs/2201.07220) labelled 26,957 of 27,588 Uniswap tokens as scams. But a scam that waits a month, or starts with more money, gets "Be careful", as SAFEREUM and CP3R did.
- **It is loud about good coins too.** Rugs die within days and the other coins were scored at 30 days, so `npm run benchmark` also scores the others two days after their pool first held $100,000. Eight of 25 are then called high risk, SPX and Mog among them. The cost is 38, against 160 for the old reading.
- **Solana is not in it.** No free service answers for past Solana state. The Solana rules use the same thresholds and are checked on a handful of tokens by hand.
- **38 coins is few**, and well-known survivors are not a random sample. Treat the numbers as "clearly better than before", not as an accuracy rate.
