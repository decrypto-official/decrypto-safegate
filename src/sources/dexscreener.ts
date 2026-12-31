/**
 * DexScreener's list of the pools a token trades in. Free, no key.
 *
 * On Solana it is where liquidity and age come from. On Ethereum it only says
 * which Uniswap v4 pools exist, because v4 has no on-chain list of them, and
 * how large the pools are that we cannot read ourselves.
 */

import type { Chain } from '../types.js';

/**
 * Coins with a market of their own. A pool's size is only worth believing when
 * the other side is one of these: anyone can mint a second coin, price it at a
 * dollar with a tiny pool, and pair a token with millions of it.
 */
const REAL_MONEY: Record<Chain, ReadonlySet<string>> = {
  ethereum: new Set([
    '0x0000000000000000000000000000000000000000', // ETH
    '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', // ETH, the way Curve writes it
    '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', // WETH
    '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', // USDC
    '0xdac17f958d2ee523a2206206994597c13d831ec7', // USDT
    '0x6b175474e89094c44da98b954eedeac495271d0f', // DAI
    '0xdc035d45d973e3ec169d2276ddab16f1e407384f', // USDS
    '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d', // USD1
    '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599', // WBTC
    '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf', // cbBTC
    '0xae7ab96520de3a18e5e111b5eaab095312d7fe84', // stETH
    '0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0', // wstETH
    '0xf939e0a03fb07f59a73314e73794be0e57ac1b4e', // crvUSD
    '0x853d955acef822db058eb8505911ed77f175b99e', // FRAX
    '0xcacd6fd266af91b8aed52accc382b4e165586e29', // frxUSD
    '0x6c3ea9036406852006290770bedfcaba0e23a0e8', // PYUSD
    '0x6c3f90f043a72fa612cbac8115ee7e52bde6e490', // 3Crv, Curve's basket of DAI, USDC and USDT
    '0x4c9edd5852cd905f086c759e8383e09bff1e68b3', // USDe
    '0x40d16fc0246ad3160ccc09b8d0d3a2cd28ae6c2f', // GHO
  ]),
  solana: new Set([
    'So11111111111111111111111111111111111111112', // SOL
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
    'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
    'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', // USD1
    '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', // PYUSD
    'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', // JitoSOL
    'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', // mSOL
  ]),
};

export interface ListedPool {
  /** A contract address, or on Uniswap v4 a 32-byte pool id. */
  id: string;
  /**
   * Twice the side that is not the token, in US dollars. Null when no figure is
   * given, or when the other coin is not one we take for real money. Not zero.
   */
  usd: number | null;
  /** The same figure whatever the other coin is. Good for "there may be more", never for an amount. */
  claimedUsd: number | null;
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
  liquidity?: { base?: number; quote?: number } | null;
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

  const plain = (a: string): string => (chain === 'ethereum' ? a.toLowerCase() : a);
  const self = plain(token);
  const pairs = (body.pairs ?? [])
    .filter((p) => p.chainId === chain)
    .map((p) => ({ ...p, base: plain(p.baseToken.address), other: plain(p.quoteToken?.address ?? '') }))
    .filter((p) => p.base === self || p.other === self);

  // What a coin is worth, from pairs that list our token first. Listed the other way
  // round, the coin's price can come from that very pool, which its owner sets.
  const prices = new Map<string, number>();
  for (const p of pairs) {
    const price = Number(p.priceUsd) / Number(p.priceNative);
    if (p.base === self && Number.isFinite(price) && price > 0 && !prices.has(p.other)) prices.set(p.other, price);
  }

  return pairs
    .map((p) => {
      const first = p.base === self;
      const quote = first ? p.other : p.base;
      const quoteUsd = prices.get(quote) ?? null;
      // Only the other side counts. The token's own side is priced by the
      // token, so a dead coin can show millions of dollars of itself.
      const held = first ? p.liquidity?.quote : p.liquidity?.base;
      const claimedUsd = held === undefined ? null : 2 * held * (quoteUsd ?? (Number(p.priceUsd) || 0));
      return {
        id: chain === 'ethereum' ? p.pairAddress.toLowerCase() : p.pairAddress,
        usd: quoteUsd !== null && REAL_MONEY[chain].has(quote) ? claimedUsd : null,
        claimedUsd,
        createdAt: p.pairCreatedAt ?? null,
        isUniswapV4: p.dexId === 'uniswap' && (p.labels ?? []).includes('v4'),
        exchange: p.dexId,
        quote,
        quoteUsd,
      };
    })
    .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
}

/**
 * Does GeckoTerminal know a pool of at least this size that is not among `known`?
 * DexScreener misses some, on Balancer for example. Null when it did not answer,
 * which is common: it allows few requests.
 *
 * It counts both sides of a pool, so a pool full of nothing but the token can look
 * like millions. That is why this answers yes or no and gives no figure.
 */
export async function listsLargerPool(token: string, known: ReadonlySet<string>, atLeastUsd: number): Promise<boolean | null> {
  interface Listed {
    attributes: { address: string; reserve_in_usd: string | null };
  }
  try {
    const response = await fetch(`https://api.geckoterminal.com/api/v2/networks/eth/tokens/${token}/pools`, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return null;
    const { data } = (await response.json()) as { data: Listed[] };
    return data.some(({ attributes: a }) => !known.has(a.address.toLowerCase()) && Number(a.reserve_in_usd) >= atLeastUsd);
  } catch {
    return null;
  }
}

/** Days since the oldest listed pool with real money in it. Anyone can open an empty one early. */
export function ageOf(listed: ListedPool[], now: number = Date.now()): number | null {
  return firstListed(listed.filter((p) => (p.usd ?? 0) >= 1000), now);
}

/** Days since the oldest listed pool, whatever it holds. The token has not traded for longer. */
export function firstListed(listed: ListedPool[], now: number = Date.now()): number | null {
  const created = listed.filter((p) => p.createdAt).map((p) => p.createdAt as number);
  return created.length === 0 ? null : Math.round((now - Math.min(...created)) / 8_640_000) / 10;
}
