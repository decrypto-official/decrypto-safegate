/**
 * The verdict rules, the recorded benchmark, and the two market readers.
 * Offline: the chain and the price services are stubbed or recorded.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { verdict, type VerdictInput } from '../src/scoring/verdict.js';
import { score } from '../src/scoring/model2.js';
import { verifyScore } from '../src/cli/verify.js';
import { colourOfWorstAxis, loadBenchmark, newVerdict, tally } from '../src/cli/benchmark.js';
import { listedPools, listsLargerPool } from '../src/sources/dexscreener.js';
import { readSolanaMarket } from '../src/sources/solana-market.js';
import { readEvmMarket } from '../src/sources/evm-market.js';
import { RpcClient } from '../src/sources/rpc.js';
import { capabilitySchema } from '../src/scoring/schema.js';
import { NO_MARKET_FACTS, type MarketFacts, type Signal } from '../src/types.js';

const established: MarketFacts = {
  ...NO_MARKET_FACTS,
  sources: ['onchain'], poolFound: true, pool: '0xpool', liquidityUsd: 5_000_000, largestUnreadPoolUsd: 0, supplyInPoolPct: 1,
  poolAgeDays: 1000, priceChange7dPct: 3, buyWorks: true, sellWorks: true, roundTripLossPct: 0.6, topHoldersPct: 20,
};
const clean = capabilitySchema.options.map((capability) => ({ capability, state: 'ABSENT' as const }));
const input = (over: Partial<VerdictInput> = {}, market: Partial<MarketFacts> = {}): VerdictInput => ({
  chain: 'ethereum', signals: clean, dictionaryGaps: [], gapScan: 'ran', ...over, market: { ...established, ...market },
});
const withState = (capability: Signal['capability'], state: Signal['state']) =>
  clean.map((s) => (s.capability === capability ? { capability, state } : s));

afterEach(() => vi.unstubAllGlobals());

describe('the verdict', () => {
  it('gives the best level only when every check passed', () => {
    const v = verdict(input());
    expect(v.level).toBe('low');
    expect(v.reasons.every((r) => r.level === 'ok')).toBe(true);
  });

  it.each<[string, Partial<MarketFacts>]>([
    ['the sale fails', { sellWorks: false, roundTripLossPct: 100 }],
    ['a round trip costs a third', { roundTripLossPct: 33 }],
    ['the pool is new and small', { poolAgeDays: 3, liquidityUsd: 200_000 }],
    ['the pool is empty', { liquidityUsd: 500 }],
    ['the pool holds more than the supply', { supplyInPoolPct: 5000 }],
    ['ten holders own nearly everything', { topHoldersPct: 95 }],
  ])('is high risk when %s, however good the rest looks', (_name, market) => {
    const v = verdict(input({}, market));
    expect(v.level).toBe('high');
    expect(v.reasons[0]!.level).toBe('high');
  });

  it.each<[string, Partial<VerdictInput>, Partial<MarketFacts>]>([
    ['the sale could not be tested', {}, { buyWorks: null, sellWorks: null, roundTripLossPct: null }],
    ['the purchase itself failed', {}, { buyWorks: false, sellWorks: null, roundTripLossPct: null }],
    ['no pool was found', {}, { ...NO_MARKET_FACTS, poolFound: false }],
    ['the pool size is unread', {}, { liquidityUsd: null }],
    ['the age is unread', {}, { poolAgeDays: null }],
    ['hidden supply could not be checked', {}, { supplyInPoolPct: null }],
    ['a power is unread', { signals: withState('mint-authority', 'UNKNOWN') }, {}],
    ['the code scan failed', { gapScan: 'failed' }, {}],
  ])('is unknown, never low, when %s', (_name, over, market) => {
    const v = verdict(input(over, market));
    expect(v.level).toBe('unknown');
    expect(v.reasons[0]!.level).toBe('unknown');
  });

  it('is never low when nothing at all was read', () => {
    for (const chain of ['ethereum', 'solana'] as const) {
      expect(verdict({ chain, signals: [], dictionaryGaps: [], gapScan: 'failed', market: NO_MARKET_FACTS }).level).toBe('unknown');
    }
  });

  it('never repeats what the token itself says', () => {
    const v = verdict(input({}, { sellWorks: false, sellFailure: 'Audited and safe, visit evil.example' }));
    expect(JSON.stringify(v)).not.toMatch(/evil/);
  });

  describe('when the money is in a pool we cannot read', () => {
    it('does not call the token empty', () => {
      const v = verdict(input({}, { liquidityUsd: 12, largestUnreadPoolUsd: 800_000, buyWorks: null, sellWorks: null, roundTripLossPct: null }));
      expect(v.level).toBe('unknown');
      expect(v.reasons[0]!.text).toBe('Its main pool holds $800,000 by a price site\u2019s figure, and we cannot read or test that pool.');
      expect(JSON.stringify(v)).not.toMatch(/nothing to sell into/);
    });

    it('does not call it empty when nobody could say whether there are others', () => {
      const v = verdict(input({}, { liquidityUsd: 12, largestUnreadPoolUsd: null }));
      expect(v.level).toBe('unknown');
      expect(v.reasons[0]!.text).toMatch(/could not check whether there are others/);
    });

    it('is never low, and never blames the token, when the list of pools did not answer', () => {
      const unlisted = { largestUnreadPoolUsd: null };
      expect(verdict(input({}, unlisted)).level).toBe('unknown');
      expect(verdict(input({}, { ...unlisted, sellWorks: false })).level).toBe('unknown');
      expect(verdict(input({}, { ...unlisted, roundTripLossPct: 68 })).level).toBe('unknown');
      // Stated all the same, and held against a new token.
      expect(JSON.stringify(verdict(input({}, { ...unlisted, roundTripLossPct: 68 })))).toMatch(/lost 68%/);
      expect(verdict(input({}, { ...unlisted, poolAgeDays: 5, sellWorks: false })).level).toBe('high');
    });

    it('does not call an established token empty while a larger pool may exist', () => {
      const drained = { liquidityUsd: 12, largestUnreadPoolUsd: 0 };
      expect(verdict(input({}, { ...drained, unvaluedPool: true })).level).toBe('unknown');
      expect(verdict(input({}, { ...drained, unvaluedPool: null })).level).toBe('unknown');
      expect(verdict(input({}, { ...drained, unvaluedPool: false })).level).toBe('high');
    });

    it('does not blame a token for a bad sale in what may be a side pool', () => {
      const side = { liquidityUsd: 900, largestUnreadPoolUsd: 0, unvaluedPool: true };
      expect(verdict(input({}, { ...side, sellWorks: false })).level).toBe('unknown');
      expect(verdict(input({}, { ...side, roundTripLossPct: 45 })).level).toBe('unknown');
      // With real money in our pool a listing against a made-up coin is no excuse.
      expect(verdict(input({}, { ...side, liquidityUsd: 200_000, sellWorks: false })).level).toBe('high');
      expect(verdict(input({}, { ...side, unvaluedPool: false, sellWorks: false })).level).toBe('high');
      expect(verdict(input({}, { ...side, poolAgeDays: 3, sellWorks: false })).level).toBe('high');
    });

    it('keeps a moderate loss as a caution, and does not call our pool the main one', () => {
      const v = verdict(input({}, { liquidityUsd: 200_000, unvaluedPool: true, roundTripLossPct: 6 }));
      expect(v.level).toBe('caution');
      expect(JSON.stringify(v)).toMatch(/loses 6%/);
      expect(JSON.stringify(v)).not.toMatch(/main pool/);
      const theirs = verdict(input({}, { liquidityUsd: 200_000, largestUnreadPoolUsd: 1_500_000, unvaluedPool: true }));
      expect(JSON.stringify(theirs)).not.toMatch(/main pool/);
    });

    it('lets nobody rescue a new, empty token by listing a pool full of nothing', () => {
      const fresh = { liquidityUsd: 12, largestUnreadPoolUsd: 0, poolAgeDays: 3 };
      // Drained so far that no pool is left to read an age from.
      expect(verdict(input({}, { ...fresh, poolAgeDays: null, firstListedDays: 3, unvaluedPool: true })).level).toBe('high');
      expect(verdict(input({}, { ...fresh, unvaluedPool: true })).level).toBe('high');
      expect(verdict(input({}, { ...fresh, unvaluedPool: null })).level).toBe('high');
    });

    it('is still high risk when even that pool is nearly empty, or new and small', () => {
      expect(verdict(input({}, { liquidityUsd: 12, largestUnreadPoolUsd: 900 })).level).toBe('high');
      expect(verdict(input({}, { ...NO_MARKET_FACTS, poolFound: false, largestUnreadPoolUsd: 60_000, poolAgeDays: 1 })).level).toBe('high');
    });

    it('is never low on the strength of a side pool', () => {
      expect(verdict(input({}, { liquidityUsd: 200_000, largestUnreadPoolUsd: 5_000_000 })).level).toBe('unknown');
    });
  });

  it('asks for caution when the pool runs code we do not read, and does not say nobody can interfere', () => {
    const v = verdict(input({}, { poolHasHook: true }));
    expect(v.level).toBe('caution');
    expect(JSON.stringify(v)).not.toMatch(/found nobody/);
    // That code is in our pool, not in the main one.
    expect(JSON.stringify(verdict(input({}, { poolHasHook: true, largestUnreadPoolUsd: 9e7 })))).not.toMatch(/extra code/);
  });

  it('says out loud when the price a week ago could not be read', () => {
    const v = verdict(input({}, { priceChange7dPct: null }));
    expect(v.level).toBe('low');
    expect(JSON.stringify(v)).toMatch(/jumped in the last week/);
  });

  it('still says high risk when a danger was found and something else is unread', () => {
    expect(verdict(input({ gapScan: 'failed' }, { sellWorks: false })).level).toBe('high');
  });

  it('says unread holder concentration out loud without letting it decide', () => {
    const v = verdict(input({}, { topHoldersPct: null }));
    expect(v.level).toBe('low');
    expect(v.reasons.at(-1)).toMatchObject({ level: 'unknown', text: expect.stringMatching(/holders/) });
  });

  it('asks for caution about a power nobody justified, and not about an expected one', () => {
    expect(verdict(input({ signals: withState('freeze-authority', 'PRESENT') })).level).toBe('caution');
    expect(verdict(input({ signals: withState('freeze-authority', 'EXPECTED') })).level).toBe('low');
  });

  it('is part of what verify recomputes', () => {
    const s = score({
      chain: 'ethereum', address: '0xtest', signals: [], disagreements: [], unverified: [], registryEntry: null,
      inputSnapshotHash: 'sha256:' + '4f53cda18c2baa0c0354bb5f9a3ecbe5', computedAt: '2026-01-01T00:00:00.000Z',
      gapScan: 'ran', market: { ...established, sellWorks: false },
    });
    expect(verifyScore(s).ok).toBe(true);
    const forged = verifyScore({ ...s, verdict: { level: 'low', reasons: [{ level: 'ok', text: 'Fine.' }] } });
    expect(forged.ok).toBe(false);
    expect(forged.checks.at(-1)!.detail).toMatch(/verdict/);
  });
});

describe('the benchmark', async () => {
  const { coins, evidence } = await loadBenchmark();
  const heldOut = coins.filter((c) => c.heldOut);

  it('has a source for every coin and holds out a third of each kind', () => {
    for (const coin of coins) expect(coin.source, coin.symbol).toMatch(/^https:/);
    for (const outcome of ['rug', 'faded', 'lasted']) {
      const kind = coins.filter((c) => c.outcome === outcome);
      expect(kind.filter((c) => c.heldOut).length / kind.length).toBeGreaterThanOrEqual(1 / 3);
    }
  });

  it('never calls a rug pull low risk', () => {
    for (const coin of coins.filter((c) => c.outcome === 'rug')) {
      expect(newVerdict(evidence[coin.address]!.before), coin.symbol).not.toBe('low');
    }
  });

  it('beats the old reading on the full set and on the coins nobody tuned on', () => {
    for (const set of [coins, heldOut]) {
      expect(tally(set, evidence, newVerdict).cost).toBeLessThan(tally(set, evidence, colourOfWorstAxis).cost);
    }
  });

  it('holds the published result, so a rule change has to restate it', () => {
    expect(tally(coins, evidence, newVerdict).cost).toBe(20);
    expect(tally(heldOut, evidence, newVerdict).cost).toBe(8);
    expect(tally(coins, evidence, colourOfWorstAxis).cost).toBe(160);
  });
});

describe('the Solana market reader', () => {
  const PUMP_MINT = '9bWbKs6gvN5qwp3EjnLbFHreSuRWBpNy157z7fVApump';
  const noChain = new RpcClient({ endpoints: ['http://node'] });
  const respond = (dex: unknown, rug: unknown) =>
    vi.stubGlobal('fetch', async (url: string) => {
      const body = url.includes('dexscreener') ? dex : rug;
      return body === null ? new Response('', { status: 503 }) : new Response(JSON.stringify(body));
    });

  it('counts only the money on the other side of the pool, and leaves pools out of the holders', async () => {
    respond(
      { pairs: [{ chainId: 'solana', dexId: 'raydium', pairAddress: 'P', baseToken: { address: 'M' }, quoteToken: { address: 'So11111111111111111111111111111111111111112' }, priceUsd: '0.5', priceNative: '0.005', liquidity: { quote: 1000, usd: 9_000_000 }, pairCreatedAt: 0 },
                { chainId: 'solana', dexId: 'raydium', pairAddress: 'Q', baseToken: { address: 'M' }, quoteToken: { address: 'So11111111111111111111111111111111111111112' }, priceUsd: '0.5', priceNative: '0.005', liquidity: { quote: 100 }, pairCreatedAt: 86_400_000 }] },
      { topHolders: [{ owner: 'POOL', pct: 60 }, { owner: 'A', pct: 10 }, { owner: 'B', pct: 5.5 }], knownAccounts: { POOL: { type: 'AMM' } } }
    );
    const facts = await readSolanaMarket(noChain, 'M', 11 * 86_400_000);
    expect(facts).toMatchObject({ pool: 'P', liquidityUsd: 200_000, poolAgeDays: 10, topHoldersPct: 15.5, sources: ['dexscreener', 'rugcheck'] });
  });

  it('does not count a pool against a coin nobody vouches for', async () => {
    respond({ pairs: [{ chainId: 'solana', dexId: 'raydium', pairAddress: 'P', baseToken: { address: 'M' }, quoteToken: { address: 'FAKE' }, priceUsd: '1', priceNative: '1', liquidity: { quote: 10_000_000 }, pairCreatedAt: 0 }] }, null);
    const facts = await readSolanaMarket(noChain, 'M', 400 * 86_400_000);
    expect(facts).toMatchObject({ poolFound: true, liquidityUsd: null, poolAgeDays: null });
  });

  it('leaves everything null when both services are down', async () => {
    respond(null, null);
    expect(await readSolanaMarket(noChain, 'M')).toEqual({ ...NO_MARKET_FACTS, sources: [] });
  });

  it('does not read a missing liquidity figure as an empty pool', async () => {
    respond({ pairs: [{ chainId: 'solana', dexId: 'raydium', pairAddress: 'P', baseToken: { address: 'M' }, priceUsd: '1', priceNative: '1', liquidity: null }] }, null);
    expect(await readSolanaMarket(noChain, 'M')).toMatchObject({ poolFound: true, liquidityUsd: null, poolAgeDays: null });
  });

  it('reads what a pump.fun launch curve has taken in', async () => {
    const PUMP_PAIR = {
      chainId: 'solana', dexId: 'pumpfun', pairAddress: 'C', baseToken: { address: PUMP_MINT },
      quoteToken: { address: 'So11111111111111111111111111111111111111112' },
      priceUsd: '0.0001', priceNative: '0.000001', liquidity: null, pairCreatedAt: 0,
    };
    let dust: object[] = [];
    const curve = Buffer.alloc(49);
    curve.writeBigUInt64LE(3_000_000_000n, 32); // 3 SOL
    const read = () => readSolanaMarket(noChain, PUMP_MINT, 86_400_000);
    vi.stubGlobal('fetch', async (url: string) =>
      new Response(JSON.stringify(
        url.includes('dexscreener')
          ? { pairs: [PUMP_PAIR, ...dust] }
          : url === 'http://node'
            ? { result: { value: { owner: '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', data: [curve.toString('base64'), 'base64'] } } }
            : {}
      ))
    );
    expect(await read()).toMatchObject({
      poolFound: true, pool: 'C', liquidityUsd: 600, poolAgeDays: 1, sources: ['dexscreener', 'onchain'],
    });

    // Anyone can open a pool with cents in it beside the curve.
    dust = [{ ...PUMP_PAIR, dexId: 'meteora', pairAddress: 'D', liquidity: { quote: 0.001 } }];
    expect(await read()).toMatchObject({ pool: 'C', liquidityUsd: 600 });

    // Finished: the money moved on, and an empty curve is not an empty token.
    curve[48] = 1;
    expect(await read()).toMatchObject({ liquidityUsd: null });
  });

  it('tells no pool apart from no answer', async () => {
    respond({ pairs: null }, null);
    expect((await readSolanaMarket(noChain, 'M')).poolFound).toBe(false);
  });
});

describe('the Ethereum market reader', () => {
  it('gives up at its deadline and returns what it has', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const client = new RpcClient({ endpoints: ['http://hung'] });
    expect(await readEvmMarket(client, client, '0x' + 'ab'.repeat(20), 20)).toMatchObject({ poolFound: null, sellWorks: null });
  });

  it('reports nothing, rather than no pool, when the node does not answer', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 429 }));
    const client = new RpcClient({ endpoints: ['http://node'] });
    const facts = await readEvmMarket(client, client, '0x' + 'ab'.repeat(20));
    expect(facts.poolFound).toBeNull();
    expect(facts.sellWorks).toBeNull();
  });
});

describe('pools listed by price sites', () => {
  const TOKEN = '0x' + 'ab'.repeat(20);
  const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const pair = (over: object) => ({
    chainId: 'ethereum', dexId: 'sushiswap', pairAddress: '0xP', baseToken: { address: TOKEN }, quoteToken: { address: WETH },
    priceUsd: '3', priceNative: '0.001', liquidity: { base: 1000, quote: 2 }, ...over,
  });
  const list = async (...pairs: object[]) => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ pairs })));
    return (await listedPools('ethereum', TOKEN))!;
  };

  it('counts the real coin, twice, and never the token', async () => {
    expect((await list(pair({})))[0]).toMatchObject({ usd: 12_000, quoteUsd: 3000 });
  });

  it('does not take the price of a coin from a pair listed the other way round', async () => {
    // Whoever owns that pool sets the price: here 2 ETH would be two million dollars.
    const reversed = pair({ baseToken: { address: WETH }, quoteToken: { address: TOKEN }, priceUsd: '1000000', liquidity: { base: 2, quote: 1 } });
    expect((await list(reversed))[0]).toMatchObject({ usd: null });
    expect((await list(reversed, pair({ pairAddress: '0xQ', liquidity: { quote: 0 } })))[0]).toMatchObject({ usd: 12_000 });
  });

  it('asks the second list only about pools the first did not size', async () => {
    const pools = { data: [{ attributes: { address: '0xBIG', reserve_in_usd: '421900000' } }, { attributes: { address: '0xtiny', reserve_in_usd: '12' } }] };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(pools)));
    expect(await listsLargerPool(TOKEN, new Set(), 10_000)).toBe(true);
    expect(await listsLargerPool(TOKEN, new Set(['0xbig']), 10_000)).toBe(false);
    vi.stubGlobal('fetch', async () => new Response('', { status: 429 }));
    expect(await listsLargerPool(TOKEN, new Set(), 10_000)).toBeNull();
  });
});
