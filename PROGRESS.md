# Progress note

Pick-up file for interrupted runs. Read this first, then `git log --oneline origin/main -5` and the open PRs.

## How the owner works
Runs happen when there is spare usage, about 2 hours each, unplanned, unattended, and can be cut off. So: small steps, push each one,
nothing half-finished on main. Work is checked by separate subagents, not only by the session that wrote it (asked for 2026-12-31).
Branches: `YYYYMMDD-topic`, e.g. `20261220-cleanup` (asked for 2026-12-31).
Standing permission (2026-12-28): one PR per piece of work, merge it when build and full suite pass and the live site is fine after.
Flag and leave unmerged: secrets, anything costing money or needing an account, data loss, scores not trusted.
Final message: 10 lines max.

## Run 1, 2026-12-28: done
Cleanup (PR 18), verdict and benchmark (PR 19), redesign (PR 20). Cost on 38 coins 160 to 20, held-out 60 to 8.

## Run 2, 2026-12-31, started 07:21 UTC, stop starting new work about 09:05 UTC
- [x] PR 21, merged: working rules in CONTRIBUTING.md, documents cut from 139 KB to 47, checked by a subagent.
- [ ] Branch `20261231-uniswap-v4` (0.10.0): reads v4 pools and launch curves, judges the largest pool. Code, tests and docs done and pushed.
      /code-review done, findings fixed. Waiting for the independent subagent's check. Then re-measure the table in UPDATE.md, PR, merge.
- [ ] Branch `20261231-forwarders` (0.11.0), built on the one above: follows clones, beacons and implementation(). Code and tests pushed.
      To do: before-and-after on real tokens, UPDATE.md entry, version, review, PR. Merge after v4.

## Data sources reachable from the container on 2026-12-28 (all keyless)
- Ethereum with history (archive): eth.drpc.org, cloudflare-eth.com, eth-mainnet.public.blastapi.io, rpc.mevblocker.io, eth-pokt.nodies.app
- Ethereum latest only: ethereum-rpc.publicnode.com. Solana: api.mainnet-beta.solana.com, solana-rpc.publicnode.com
- api.dexscreener.com, api.geckoterminal.com, api.gopluslabs.io, api.rugcheck.xyz, api.honeypot.is, coins.llama.fi
- UNTESTED (blocked or limited here, not known dead): web.archive.org, api.coingecko.com (429), eth.blockscout.com (403)

## Ideas for a later run (not started, not promised)
- Holder concentration on Ethereum is not read.
- Solana has no benchmark: no free source of past Solana state was found.
- Uniswap v4 and other exchanges are not read, so tokens trading only there get "Not enough data". WETH does too, because the test trade needs a WETH pair.
- Registry entries expire: the first on 2027-03-02, most on 2027-07-22.

## Known, harmless, cause not found
On the live site about 1 in 10 first loads in a fresh browser logs React hydration error 418. React redraws the page within
milliseconds and it works. Not reproduced locally (32 clean loads). Whether the old design had it too could not be checked:
old deployments need a Vercel login.

Do not load the live site in fast loops. Vercel's bot protection starts answering 403 with a challenge, which looks like missing
scripts and a broken page. That is what the failed checks after the 0.9.0 deploy were.
