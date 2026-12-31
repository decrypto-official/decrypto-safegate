/**
 * DexScreener's list of the pools a token trades in. Free, no key.
 *
 * On Solana it is where liquidity and age come from. On Ethereum it only says
 * which Uniswap v4 pools exist, because v4 has no on-chain list of them, and
 * how large the pools are that we cannot read ourselves.
 */

import type { Chain } from '../types.js';

export interface ListedPool {
  /** A contract address, or on Uniswap v4 a 32-byte pool id. */
  id: string;
  /** Twice the side that is not the token, in US dollars. Null when no figure is given, which is not zero. */
  usd: number | null;
  createdAt: number | null;
  isUniswapV4: boolean;
  /** Which exchange, as DexScreener names it. */
  exchange: string;
  /** Address of the coin on the other side. */
  quote: string;
  /** Its price in US dollars, implied by this pool. */
  quoteUsd: number | null;
}

interface Pair {
  chainId: string;
  dexId: string;
  labels?: string[];
  pairAddress: string;
  baseToken: { address: string };
  quoteToken?: { address: string };
  priceUsd?: string;
  priceNative?: string;
  liquidity?: { quote?: number } | null;
  pairCreatedAt?: number;
}

/** Null when the service did not answer. An empty list means it knows of no pool. */
export async function listedPools(chain: Chain, token: string): Promise<ListedPool[] | null> {
  let body: { pairs: Pair[] | null };
  try {
    const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${token}`, { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) return null;
    body = (await response.json()) as { pairs: Pair[] | null };
  } catch {
    return null;
  }

  const same = (a: string): boolean => (chain === 'ethereum' ? a.toLowerCase() === token.toLowerCase() : a === token);
  return (body.pairs ?? [])
    .filter((p) => p.chainId === chain && same(p.baseToken.address))
    .map((p) => {
      // Only the other side counts. The token's own side is priced by the
      // token, so a dead coin can show millions of dollars of itself.
      const quoteUsd = Number(p.priceUsd) / Number(p.priceNative);
      const usd = 2 * (p.liquidity?.quote ?? NaN) * quoteUsd;
      return {
        id: chain === 'ethereum' ? p.pairAddress.toLowerCase() : p.pairAddress,
        usd: Number.isFinite(usd) ? usd : null,
        createdAt: p.pairCreatedAt ?? null,
        isUniswapV4: p.dexId === 'uniswap' && (p.labels ?? []).includes('v4'),
        exchange: p.dexId,
        quote: p.quoteToken?.address ?? '',
        quoteUsd: Number.isFinite(quoteUsd) && quoteUsd > 0 ? quoteUsd : null,
      };
    })
    .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
}

/** Days since the oldest listed pool with real money in it. Anyone can open an empty one early. */
export function ageOf(listed: ListedPool[], now: number = Date.now()): number | null {
  const created = listed.filter((p) => (p.usd ?? 0) >= 1000 && p.createdAt).map((p) => p.createdAt as number);
  return created.length === 0 ? null : Math.round((now - Math.min(...created)) / 8_640_000) / 10;
}
