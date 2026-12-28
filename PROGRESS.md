# Progress note (lives only on this branch, never merged)

Pick-up file for interrupted runs. Read this first, then `git log --oneline origin/main -5` and the open PRs.
Session budget: 2 hours, started 2026-12-28 15:27 UTC, stop starting new work about 17:15 UTC.

## The job (from the owner, 2026-12-28)
Three parts, each its own branch + PR, merged in order when build and full suite pass. Owner is not watching.
1. `claude/part1-cleanup`: dead code, deps, wrong comments, docs match code, short CLAUDE.md.
2. `claude/part2-verdict`: replace dead data sources, build a test set of real coins (rugs / faded hype / lasted, sourced,
   one third held out and never tuned on), score old logic, improve it. Rug called safe = worst error. Missing data = unknown.
   Done when new beats old on full set, no worse on held-out, every verdict shows reasons.
3. `claude/part3-redesign`: minimalist, verdict first (words + colour), then reasons, then details. Phone + desktop
   screenshots, one fresh subagent design review, two rounds max.
Flag, leave unmerged: secrets in history, anything costing money or needing an account, data loss, scores not trusted.
Main auto-deploys to https://decrypto-safegate.vercel.app. Check it after each merge, revert if broken.
Final message: 10 lines max (merged, old/new scores, could not check, needs owner).

## Baseline before any change (main ca441c1)
- Installs, typechecks, builds. 137 offline tests pass, 177 with live reads. Live site: all 7 pages 200, API answers.
- BROKEN: `rpc.flashbots.net`, the only fallback Ethereum endpoint, now refuses `eth_call`. No real failover exists.
- BROKEN: `npm test` rewrites the tracked DISCLOSURE.md (test imports a CLI file whose main() runs on import).
- BROKEN: nightly Live workflow is `disabled_inactivity` since 2026-11-16.
- npm audit: criticals in vitest 2 and next 15 dependencies.
- Docs known wrong: README "Ethereum has no name setter"; UPDATE 0.7.0 "four tokens move" (DAO is a fifth) and "no hash moves";
  UPDATE 0.7.1 "no sampled token moves" was measured on six tokens only; comments saying every spelling came from a clean-reading token.

## Data sources reachable from the container on 2026-12-28 (all keyless)
- Ethereum with history (archive): eth.drpc.org, cloudflare-eth.com, eth-mainnet.public.blastapi.io, rpc.mevblocker.io, eth-pokt.nodies.app
- Ethereum latest only: ethereum-rpc.publicnode.com. Solana: api.mainnet-beta.solana.com, solana-rpc.publicnode.com
- api.dexscreener.com, api.geckoterminal.com, api.gopluslabs.io, api.rugcheck.xyz, api.honeypot.is, coins.llama.fi
- UNTESTED (blocked or limited here, not known dead): web.archive.org, api.coingecko.com (429), eth.blockscout.com (403)

## Status
- [x] Part 1: merged as PR 18, checked live. Nightly Live workflow re-enabled.
- [x] Part 2: merged as PR 19. Cost on 38 coins 160 to 20, held-out 60 to 8. Test set in benchmark/.
- [x] Part 3: merged as PR 20, checked live on phone and desktop sizes.

All three parts are done. Nothing is half-finished.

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
