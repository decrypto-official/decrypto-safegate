# Safegate

Reads what a crypto token's code allows, straight from Ethereum and Solana, and reports it with reasons and with how much could be checked. A TypeScript engine and CLI (`src/`), a Next.js dashboard that imports the engine directly (`apps/web/`), and two folders of reviewed JSON that hold most of the value (`patterns/`, `registry/`). No API keys, no database.

METHODOLOGY.md defines the score. UPDATE.md is the changelog. Pushing to `main` deploys https://decrypto-safegate.vercel.app.

## Run and test

```bash
npm ci && (cd apps/web && npm ci)       # both installs; the tests cover the dashboard
npm run safegate -- score ethereum 0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984
(cd apps/web && npm run dev)            # http://localhost:3100

npm run typecheck && npm run validate && npm run disclosure:check && npm test
(cd apps/web && npm run build)          # also checks patterns/ and registry/ were bundled
npm run test:live                       # reads mainnet; run it when a pattern or rule changes
```

`npm run benchmark` scores 38 coins with known outcomes, offline. Before changing `src/scoring/verdict.ts`, read `benchmark/README.md`: tune on `-- --tuning` output only, and never on the held-out coins.

CI runs the offline steps. `npm run census` and `npm run sweep` measure; they never gate.

## Working here

- Never commit to `main`. Branch, open a PR, the owner merges unless they say otherwise.
- After each task, run `/code-review` and `/patch-review` on the diff and act on the findings. Tests passing is the weaker signal here: the usual failure is a confident wrong reading, not a crash.
- Never add a `Signed-off-by` line. It is the author's own legal statement; leave that PR box unticked and say so.

## Traps

- **A failed read must never look clean.** `value: undefined` means "could not look" and becomes `UNKNOWN`; `null` means "looked, nothing there" and becomes `ABSENT`. Mixing them up turns a rate limit into an all-clear.
- **`src/scoring/` is pure.** No network, clock or files, because `safegate verify` recomputes a published score from its own contents.
- **Registry entries expire.** Past `reviewDue` an entry stops lowering scores. `npm run validate` lists the overdue ones. The first is due 2027-03-02, most on 2027-07-22.
- **Public RPC endpoints die quietly.** The list is in `src/sources/rpc.ts`.
- **GitHub disables the nightly Live workflow after 60 days without a commit.** Re-enable it in the Actions tab.
- **Numbers in the docs are measured.** Check each one against the file or run it cites. A methodology change needs a version bump and a before/after table.
