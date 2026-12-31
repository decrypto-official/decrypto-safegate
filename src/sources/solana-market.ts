/**
 * Whether a Solana token can be traded, and who holds it.
 *
 * Unlike Ethereum this is mostly not our own reading. Solana has many pool
 * programs, and the public RPC refuses the holder query, so liquidity and age
 * come from DexScreener and holders from RugCheck. Both are free and need no
 * key. Either can be down: what it would have supplied is then null, which the
 * verdict reports as unknown.
 *
 * One pool program is read directly: pump.fun's launch curve, where most new
 * tokens start and for which DexScreener gives no figure.
 */

import { base58 } from '@scure/base';
import { NO_MARKET_FACTS, type MarketFacts } from '../types.js';
import { LIMITS } from '../scoring/verdict.js';
import { ageOf, firstListed, listedPools } from './dexscreener.js';
import { findPda } from './metaplex.js';
import type { RpcClient } from './rpc.js';

interface RugReport {
  topHolders: Array<{ owner: string; pct: number }> | null;
  knownAccounts: Record<string, { type: string }> | null;
}

async function rugCheckReport(mint: string): Promise<RugReport | null> {
  try {
    const response = await fetch(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`, { signal: AbortSignal.timeout(12_000) });
    return response.ok ? ((await response.json()) as RugReport) : null;
  } catch {
    return null;
  }
}

const PUMP_FUN = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';

/** What launch curves are paid in, and its decimals. */
const CURVE_COINS: Record<string, number> = {
  So11111111111111111111111111111111111111112: 9,
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 6,
};

/** Where a finished launch curve puts its money. */
const MOVES_TO = new Set(['pumpswap', 'raydium']);

/**
 * What a pump.fun launch curve has taken in, which is all anyone can sell into,
 * in the smallest unit of the coin it is paid in.
 *
 * The account is an 8-byte tag, then u64 fields: virtual tokens, virtual coin,
 * real tokens, real coin, supply. `finished` when the sale is over and the money
 * has moved to a real pool. Null when there is no curve or it could not be read.
 */
export async function launchCurveMoney(client: RpcClient, mint: string): Promise<number | 'finished' | null> {
  const { address } = findPda([new TextEncoder().encode('bonding-curve'), base58.decode(mint)], PUMP_FUN);
  const account = await client
    .call<{ value: { owner: string; data: [string, string] } | null }>('getAccountInfo', [address, { encoding: 'base64' }])
    .catch(() => null);
  if (account?.value?.owner !== PUMP_FUN) return null;
  const data = Buffer.from(account.value.data[0], 'base64');
  if (data.length < 49) return null;
  return data[48] === 0 ? Number(data.readBigUInt64LE(32)) : 'finished';
}

export async function readSolanaMarket(client: RpcClient, mint: string, now: number = Date.now()): Promise<MarketFacts> {
  const [listed, report] = await Promise.all([listedPools('solana', mint), rugCheckReport(mint)]);
  const facts: MarketFacts = { ...NO_MARKET_FACTS, sources: [] };

  if (listed) {
    facts.sources.push('dexscreener');
    const deepest = listed[0];
    facts.poolFound = deepest !== undefined;
    if (deepest) {
      facts.pool = deepest.id;
      facts.liquidityUsd = deepest.usd === null ? null : Math.round(deepest.usd);
      facts.poolAgeDays = ageOf(listed, now);
    }

    // Anyone can open a pool with cents in it beside a launch curve, so the curve
    // is read whenever one is listed, and the larger of the two is the main pool.
    const curve = listed.find((p) => p.exchange === 'pumpfun');
    const decimals = curve && CURVE_COINS[curve.quote];
    const money = curve ? await launchCurveMoney(client, mint) : null;
    const nearlyEmpty = (facts.liquidityUsd ?? 0) < LIMITS.deadPoolUsd;
    if (curve && typeof money === 'number' && decimals && curve.quoteUsd) {
      facts.sources.push('onchain');
      const usd = Math.round((2 * money * curve.quoteUsd) / 10 ** decimals);
      if (usd >= (facts.liquidityUsd ?? 0)) {
        facts.pool = curve.id;
        facts.liquidityUsd = usd;
        facts.poolAgeDays = curve.createdAt === null ? null : Math.round((now - curve.createdAt) / 8_640_000) / 10;
      }
    } else if (curve && nearlyEmpty && !(money === 'finished' && listed.some((p) => p.usd !== null && MOVES_TO.has(p.exchange)))) {
      // The curve is unread, or paid in a coin we cannot value, or finished with its
      // new pool not listed yet. The money is somewhere we did not see.
      facts.liquidityUsd = null;
    }
    if (facts.liquidityUsd !== null && nearlyEmpty) {
      facts.unvaluedPool = listed.some((p) => p.usd === null && (p.claimedUsd ?? 0) >= LIMITS.deadPoolUsd);
      facts.firstListedDays = firstListed(listed, now);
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
