# Safegate

Paste a crypto token's address and get a verdict with its reasons: can you sell it, what money backs it, and what can its owners do to you. A TypeScript engine and CLI (`src/`), a Next.js dashboard that imports the engine directly (`apps/web/`), and two folders of reviewed JSON (`patterns/`, `registry/`). No API keys, no database.

**Start here.** Unfinished work from an earlier run is described in `PROGRESS.md` on the newest `*-progress` branch: `git ls-remote --heads origin '*-progress'`. The rules for every change, branch names included, are in CONTRIBUTING.md, imported below.

@CONTRIBUTING.md

## Commands

```bash
npm ci && (cd apps/web && npm ci)       # both; the tests cover the dashboard
npm run safegate -- score ethereum 0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984
(cd apps/web && npm run dev)            # http://localhost:3100

# The full check. CI runs the same steps.
npm run typecheck && npm run validate && npm run disclosure:check && npm test
(cd apps/web && npm run build)          # also checks patterns/ and registry/ were bundled

npm run test:live                       # the same tests plus the ones that read mainnet
npm run benchmark                       # the verdict on 38 coins with known outcomes, offline
```

`npm run seed-scores`, `census` and `sweep` read mainnet and measure. They never gate.

## Traps

- **A failed read must never look clean.** `value: undefined` means "could not look" and becomes `UNKNOWN`; `null` means "looked, nothing there" and becomes `ABSENT`. In `market`, `null` is never good news. Mixing them up turns a rate limit into an all-clear.
- **Tests passing is the weaker signal.** The usual failure here is a confident wrong reading, not a crash. Compare a reading with a second source before trusting it.
- **Registry entries expire.** Past `reviewDue` an entry stops lowering scores. `npm run validate` lists the overdue ones. The first is due 2027-03-02, most on 2027-07-22.
- **Public endpoints die quietly.** The lists are in `src/sources/rpc.ts`. The live tests check every one.
- **GitHub disables the nightly Live workflow after 60 days without a commit.** Re-enable it in the Actions tab.
- **Do not load the live site in fast loops.** Vercel's bot protection answers 403 with a challenge, which looks like a broken page.
