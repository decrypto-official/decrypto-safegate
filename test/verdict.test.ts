/**
 * The verdict rules, the recorded benchmark, and the two market readers.
 * Offline: the chain and the price services are stubbed or recorded.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { verdict, type VerdictInput } from '../src/scoring/verdict.js';
import { score } from '../src/scoring/model2.js';
import { verifyScore } from '../src/cli/verify.js';
import { colourOfWorstAxis, loadBenchmark, newVerdict, tally } from '../src/cli/benchmark.js';
import { readSolanaMarket } from '../src/sources/solana-market.js';
import { readEvmMarket } from '../src/sources/evm-market.js';
import { RpcClient } from '../src/sources/rpc.js';
import { capabilitySchema } from '../src/scoring/schema.js';
import { NO_MARKET_FACTS, type MarketFacts, type Signal } from '../src/types.js';

const established: MarketFacts = {
  ...NO_MARKET_FACTS,
  sources: ['onchain'], poolFound: true, pool: '0xpool', liquidityUsd: 5_000_000, supplyInPoolPct: 1,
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
  const respond = (dex: unknown, rug: unknown) =>
    vi.stubGlobal('fetch', async (url: string) => {
      const body = url.includes('dexscreener') ? dex : rug;
      return body === null ? new Response('', { status: 503 }) : new Response(JSON.stringify(body));
    });

  it('counts only the money on the other side of the pool, and leaves pools out of the holders', async () => {
    respond(
      { pairs: [{ pairAddress: 'P', baseToken: { address: 'M' }, priceUsd: '0.5', priceNative: '0.005', liquidity: { quote: 1000, usd: 9_000_000 }, pairCreatedAt: 0 },
                { pairAddress: 'Q', baseToken: { address: 'M' }, priceUsd: '0.5', priceNative: '0.005', liquidity: { quote: 100 }, pairCreatedAt: 86_400_000 }] },
      { topHolders: [{ owner: 'POOL', pct: 60 }, { owner: 'A', pct: 10 }, { owner: 'B', pct: 5.5 }], knownAccounts: { POOL: { type: 'AMM' } } }
    );
    const facts = await readSolanaMarket('M', 11 * 86_400_000);
    expect(facts).toMatchObject({ pool: 'P', liquidityUsd: 200_000, poolAgeDays: 10, topHoldersPct: 15.5, sources: ['dexscreener', 'rugcheck'] });
  });

  it('leaves everything null when both services are down', async () => {
    respond(null, null);
    expect(await readSolanaMarket('M')).toEqual({ ...NO_MARKET_FACTS, sources: [] });
  });

  it('does not read a missing liquidity figure as an empty pool', async () => {
    respond({ pairs: [{ pairAddress: 'P', baseToken: { address: 'M' }, priceUsd: '1', priceNative: '1', liquidity: null }] }, null);
    expect(await readSolanaMarket('M')).toMatchObject({ poolFound: true, liquidityUsd: null, poolAgeDays: null });
  });

  it('tells no pool apart from no answer', async () => {
    respond({ pairs: null }, null);
    expect((await readSolanaMarket('M')).poolFound).toBe(false);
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
