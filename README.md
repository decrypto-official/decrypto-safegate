# Decrypto Safegate

Paste a crypto token's address and see whether to worry: can you sell it, is there money behind it, how long has it traded, and what can its owners do to you.

Ethereum and Solana. Try it at [decrypto-safegate.vercel.app](https://decrypto-safegate.vercel.app), or run it yourself. No API keys.

You get a verdict with every reason for it. It never says "safe", and when it could not check something that matters, it says so instead of guessing.

On 13 documented Ethereum rug pulls, read just before each happened, it says "High risk" for 11 and "Be careful" for 2. [benchmark/](benchmark/README.md) says how that was measured, and what it does not show.

## Run it

Node 22.12 or newer.

```bash
npm install
npm run safegate -- score ethereum 0x6982508145454Ce325dDbE47a25d4ec3d2311933
npm run safegate -- score solana EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v

(cd apps/web && npm install && npm run dev)   # the dashboard, on port 3100
```

What it prints for USDC on Solana, on 2026-12-31, after the token's name:

```
VERDICT       No major red flags
  ok Its main pool holds $2.5 million.
  ok It has traded for at least 4 years.
  ok We found nobody who can create, freeze, block or tax it, beyond what is
     expected for this token.
   ? We could not read how concentrated the holders are.
```

Below that comes the working: seven powers someone could hold over the token, three scores, and the limits of the report. USDC can be minted and frozen by its issuer. Most scanners flag both. Safegate shows both and says why they are there: a regulated issuer needs them. An expected power is still a power.

## Check it yourself

Why trust a rating from someone with an interest in crypto? You should not have to. The method, the data and the code are here, and anyone can recompute a result:

```bash
npm run -s safegate -- score ethereum 0x6982508145454Ce325dDbE47a25d4ec3d2311933 --json > pepe.json
npm run safegate -- verify pepe.json   # from the file alone, no network
```

The website serves the same data at `/api/score?chain=ethereum&address=0x...`.

## How it is built

| Folder | What is in it |
|---|---|
| `patterns/` | Where to look for each power, on each kind of contract. Plain JSON |
| `registry/` | Which powers are expected for which token, with evidence. Plain JSON |
| `src/` | The engine: reads the chain, applies the patterns, computes the result |
| `apps/web/` | The dashboard and the public API |
| `benchmark/` | 38 coins with known outcomes, scored as they looked before |
| `docs/samples/` | Measurements that `UPDATE.md` cites |

Knowing where to look is most of the work. The usual place says USDC on Ethereum cannot be upgraded; an older one says it can. UNI has no `owner()`, and its admin sits behind `minter()`. Scanners collected such cases in private. Here they are published, one file each.

## Read more

- [METHODOLOGY.md](METHODOLOGY.md): how the verdict and the scores are computed
- [LIMITATIONS.md](LIMITATIONS.md): what it cannot tell you. Read this before relying on it
- [CONTRIBUTING.md](CONTRIBUTING.md): the rules for changing anything
- [GOVERNANCE.md](GOVERNANCE.md) and [DISCLOSURE.md](DISCLOSURE.md): who decides, and our commercial interests
- [UPDATE.md](UPDATE.md): what changed

## Licence

[Apache-2.0](LICENSE), the whole repository. Use it, fork it, build a paid product on it. Keep the `NOTICE` file and state your changes: a score computed against a different registry is not comparable to one from this one.
