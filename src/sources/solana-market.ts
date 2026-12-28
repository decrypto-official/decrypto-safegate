/**
 * Whether a Solana token can be traded, and who holds it.
 *
 * Unlike Ethereum this is not our own reading. Solana has many pool programs,
 * and the public RPC refuses the holder query, so liquidity and age come from
 * DexScreener and holders from RugCheck. Both are free and need no key. Either
 * can be down: what it would have supplied is then null, which the verdict
 * reports as unknown.
 */

import { NO_MARKET_FACTS, type MarketFacts } from '../types.js';

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

interface DexPairs {
  pairs: Array<{
    pairAddress: string;
    baseToken: { address: string };
    priceUsd?: string;
    priceNative?: string;
    liquidity?: { quote?: number } | null;
    pairCreatedAt?: number;
  }> | null;
}

interface RugReport {
  topHolders: Array<{ owner: string; pct: number }> | null;
  knownAccounts: Record<string, { type: string }> | null;
}

export async function readSolanaMarket(mint: string, now: number = Date.now()): Promise<MarketFacts> {
  const [dex, report] = await Promise.all([
    getJson<DexPairs>(`https://api.dexscreener.com/latest/dex/tokens/${mint}`),
    getJson<RugReport>(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`),
  ]);
  const facts: MarketFacts = { ...NO_MARKET_FACTS, sources: [] };

  if (dex) {
    facts.sources.push('dexscreener');
    const pools = (dex.pairs ?? [])
      .filter((p) => p.baseToken.address === mint)
      .map((p) => {
        // Only the other side counts. The token's own side is priced by the
        // token, so a dead coin can show millions of dollars of itself.
        const quoteUsd = Number(p.priceUsd) / Number(p.priceNative);
        const usd = 2 * (p.liquidity?.quote ?? NaN) * quoteUsd;
        // No figure is not zero: a token still on a launch curve has none.
        return { address: p.pairAddress, usd: Number.isFinite(usd) ? usd : null, created: p.pairCreatedAt };
      })
      .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
    const deepest = pools[0];
    facts.poolFound = deepest !== undefined;
    if (deepest) {
      facts.pool = deepest.address;
      facts.liquidityUsd = deepest.usd === null ? null : Math.round(deepest.usd);
      // The oldest pool with real money in it. Anyone can open an empty one early.
      const created = pools.filter((p) => (p.usd ?? 0) >= 1000 && p.created).map((p) => p.created as number);
      if (created.length > 0) facts.poolAgeDays = Math.round((now - Math.min(...created)) / 8_640_000) / 10;
    }
  }

  if (report?.topHolders && report.topHolders.length > 0) {
    facts.sources.push('rugcheck');
    const isPool = (owner: string): boolean => report.knownAccounts?.[owner]?.type === 'AMM';
    const largest = report.topHolders.filter((h) => !isPool(h.owner)).slice(0, 10);
    facts.topHoldersPct = Math.round(10 * largest.reduce((sum, h) => sum + h.pct, 0)) / 10;
  }

  return facts;
}
