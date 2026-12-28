# Decrypto Safegate

An open, reproducible way to read what a crypto token can do to you.

Safegate gives a one-line verdict with its reasons: can you sell it, is there money behind it, how long has it traded, and what can its owners do to you. Underneath, it reads the token's structure directly from the chain, scores it on three axes, and always says how much it could check. A stranger can recompute every score.

On 13 documented Ethereum rug pulls, read just before each happened, it says "High risk" for 11 and "Be careful" for 2. The version before it painted all 13 green. See [benchmark/](benchmark/README.md) for how that was measured and what it does not show.

Ethereum and Solana. A pattern dictionary, a reviewed registry, a CLI and a dashboard. `npm run validate` prints the current pattern and registry counts. Methodology 0.4.1; changes are in [UPDATE.md](UPDATE.md).

## Why

Every tool that rates tokens has the same problem: the people publishing the rating have a commercial interest in the thing being rated, and their method is closed. "Trust us" cannot be verified from outside.

The fix is reproducibility. If anyone can take public inputs, apply a published method, and get the same score, no commercial relationship can bend a number a stranger can recompute. This repository is the method, the data, and the code, and `safegate verify` recomputes any published score from its own contents with no network.

## One example

Solana USDC has an active mint authority and an active freeze authority. On most scanners those are the two scariest flags a token can carry. USDC is also the safest token in this registry. Both are true: a regulated issuer must mint against reserves and must be able to freeze on lawful order.

Captured from the CLI on 2026-09-06, before the verdict was added at the top:

```
USDC (USD Coin)  solana EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
registry: fiat-stablecoin  verified 2026-07-22 by decrypto

AXES (higher is worse)
  control       ....................   0   4/4 checks resolved
  transparency  #################### 100   1/1 checks resolved
  exit          ....................   0   2/2 checks resolved

COVERAGE      100% (7 of 7 applicable checks resolved)
INCIDENT      insufficient-data

SIGNALS
  [PRESENT ] metadata-mutability [transparency]
      Metadata mutability is present (2wmVCSfPxG..., via spl-update-authority).
      No registry entry justifies it for this token.
  [EXPECTED] freeze-authority [control]
      Freeze authority is present (7dGbd2QZcC..., via spl-freeze-authority), and
      the registry records it as expected for this token. Legally required. US
      permitted stablecoin issuers must retain the ability to freeze and seize
      on lawful order. ... An expected capability is still a capability: the
      holder can use it.
  [ABSENT  ] transfer-restriction [exit]
      Transfer restriction cannot be present: the legacy Token program has no
      mechanism for transfer restriction; its whole privileged surface is mint
      authority and freeze authority, both of which were read.
```

No level of the verdict says "safe". The report says which capabilities exist, which are justified and by whom, what it could not check, and what it cannot know. The transparency 100 is real and explained in [METHODOLOGY.md](METHODOLOGY.md) §3: metadata mutability is the only transparency capability, so it decides that axis alone.

## Getting started

Node 22.12 or newer.

```bash
npm install
npm run safegate -- score solana EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
npm run safegate -- score ethereum 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48
npm run safegate -- score ethereum 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 --json > usdc.json
npm run safegate -- verify usdc.json   # recomputes the hash and the axes from the file alone
npm test              # offline; run `npm ci` in apps/web once first
npm run test:live     # also reads mainnet
(cd apps/web && npm ci && npm run dev)   # the dashboard, on port 3100
```

No API keys. Both chains are read through free public RPC endpoints. An address that holds no token (a wallet, an empty address, a Solana holder account) is refused rather than scored.

## How it works

```
sources/    read the chain; on Solana, DexScreener and RugCheck for trading facts.
patterns/   the dictionary: which slot, selector, field or extension, for which shape.
signals/    PRESENT | EXPECTED | ABSENT | UNKNOWN. absence is never safety.
registry/   which capabilities are expected, for which address, with evidence.
scoring/    pure functions: the axes and the verdict. same inputs, same bytes.
benchmark/  38 coins with known outcomes, scored as they looked before.
apps/web/   the dashboard and the public /api/score endpoint.
docs/samples/  measured samples: the tokens people actually trade, scored before and after a change.
```

Three axes, each 0 to 100, higher is worse, never combined into one number:

| Axis | The question |
|---|---|
| Control | How much do I have to trust them not to act against me? |
| Transparency | How much can I check for myself? |
| Exit | If this goes bad, can I get out? |

Two rules shape everything. **Absence is never safety**: what we could not check is `UNKNOWN`, costs coverage, and never counts as clean. **A bare score is not obtainable**: axes, coverage, reasoning and limitations always travel together, in the API and the CLI.

## Why the dictionary matters

USDC on Ethereum reads as not upgradeable through the standard EIP-1967 slot; it uses the older zeppelinos slot. UNI's `owner()` reverts, so Ownable is not its design and its admin is `minter()`; a token whose `owner()` answers the zero address is the renounced one, and the two are said differently. WETH9 answers every function selector with empty data, which read as "every function exists" until 0.2.0. Knowing which slot and which selector, for which contract shape, is what commercial scanners accumulated privately. Publishing it is the point, and every case above is locked in the test suite.

No getter says who can rename an Ethereum token, so metadata mutability is read there two other ways: a balance computed from a factor rather than stored, and a verified absence on a contract whose fixed bytecode dispatches no setter we know. About 3% of 1,200 sampled tokens do carry a setter; those stay `UNKNOWN`, with the setter named. Where no pattern reads a capability, the score says so and the coverage figure drops. Where a contract exposes a privileged function the dictionary cannot read, it is reported as a `dictionaryGaps` entry, never folded into the score.

## What it cannot do

Read [LIMITATIONS.md](LIMITATIONS.md) before relying on anything here. Short version: it reads what is there, and predicts nothing. It cannot see team intent, custody, private agreements or unlock schedules, and it cannot tell you whether a token will rug.

## Contributing

`patterns/` and `registry/` are plain JSON and carry most of the value. The bar is high on purpose. See [CONTRIBUTING.md](CONTRIBUTING.md) and [GOVERNANCE.md](GOVERNANCE.md).

## Disclosure

Safegate is published by Decrypto, which has commercial interests in crypto. Any commercial relationship with a rated issuer is recorded in the registry, generated into [DISCLOSURE.md](DISCLOSURE.md), and checked in CI.

## Licence

[Apache-2.0](LICENSE), the whole repository: code, dictionary, registry, docs. Use it, fork it, build a paid product on it. Keep the `NOTICE` file and state your changes; a score computed against a modified registry is not comparable to one computed against this one.
