# Limitations

What Safegate cannot tell you. **A good result is not permission to buy anything.**

## 1. It reads today, and predicts nothing

A report is a snapshot. The people behind a token can empty its pool, or use a power they hold, one minute later. An upgradeable contract can change in the next block. Check `computedAt`.

## 2. What happens off the chain is invisible

Who the team are and what they intend, who really holds a key, private agreements, unlock schedules, legal trouble. Many rug pulls run on exactly these.

## 3. What the verdict misses

- **A patient or well-funded scam.** On the [benchmark](benchmark/README.md), 11 of 13 rug pulls were called high risk just before they happened. The two called only "Be careful" had the most money in them.
- **Good coins that are new.** The same rule that catches rugs also flagged 8 of 25 coins that were not rugs, two days after their pool first held $100,000.
- **Pools we do not look at.** On Ethereum we read Uniswap v2, v3 and v4. A token whose money is mostly elsewhere, on Curve for example, reads "Not enough data". So does one in a v4 pool that was opened in an unusual way, because its settings cannot be looked up. This depends on a price site listing that pool against a coin we know. If none does, we take a smaller pool for the main one: rETH's largest is on Curve against osETH, and we judge it on one of $128,000.
- **A v4 token that taxes transfers** fails the test sale, as it does in Uniswap's own router, although a special contract could sell it.
- **A token can behave for the test.** It can let small, first or same-block sales through, or sales by a contract, and block yours. A sale that works in our test is good evidence, not proof.
- **Hooks.** Code attached to a Uniswap v4 pool can change fees or stop trades. We say when it is there, and do not read it.
- **The test sale happens in the same block as the purchase.** A token that makes buyers wait before selling fails it, although it may be sellable later.
- **Lockers.** A locked pool counts as secured, without reading when the lock ends.
- **On Solana, other people's data.** DexScreener and RugCheck supply the trading facts, except on pump.fun's launch curve, and nothing cross-checks them. No sale is simulated.

## 4. Holder concentration is not our own reading

On Solana the figure is RugCheck's, marked as theirs and unconfirmed. On Ethereum it is not read at all. Even a correct figure is ambiguous: a treasury or a locker looks like a whale unless its address is labelled.

## 5. Patterns are always incomplete

We read the contract shapes we know. A capability no pattern reads is `UNKNOWN` and costs coverage, so that gap is visible.

As a second line of defence we scan the token's code for privileged functions no pattern reads, and publish them as `dictionaryGaps`. That scan matches a table of names we thought to include. **A token using an admin pattern we have never seen can still under-report its capabilities.** On Solana the scan covers the mint's extension list, which is complete, so an unknown extension is always reported. A mint's relationship to any other program is outside what the extension list can tell us.

Some gaps cannot be closed. DAI keeps its list of minters in a form with no fixed place to read, so that gap is on every DAI report.

**Code behind a forwarder we cannot follow** is not read. The report then says the scan failed, and the verdict is "Not enough data" at best. A contract that has a token's functions itself, and hands the work to another contract, is caught only when we know the name it uses for that contract. GUSD is one we know. A forwarder written to look like a plain token is not caught either.

**Tokens built with recent Vyper**, such as new Curve pool tokens, can keep their function names in a table our scan does not read. The scan then usually counts as failed, and could in theory miss a function without saying so.

**The weakest reading in the project** is `ABSENT` for metadata mutability on Ethereum. It rests on our list of functions that can rename a token. One missing from the list makes a token read as unable to change its name when it can. That has happened: a sweep of live tokens in September 2026 found several. `npm run sweep` measures it again.

## 6. The registry is human judgement

People write and approve entries, so one can be wrong or out of date. No entry means nothing either way. `EXPECTED` is not safe: Circle can freeze your USDC, and that is what the entry says.

## 7. Coverage is not safety

It measures how much we could check, not how good the token is. A simple token with nothing to find gets full coverage.

## 8. Nothing here is about value

Not whether the token is a good investment, fairly priced, well run or useful. A worthless token can have no red flags at all.

## 9. Not financial advice

Safegate is an informational tool. Its publisher has commercial interests in crypto, declared in [DISCLOSURE.md](DISCLOSURE.md). Nothing here is a recommendation to buy, sell or hold anything.
