/**
 * Whether an Ethereum token can actually be traded, read from the chain.
 *
 * What a contract allows is half the question. Most rug pulls need no unusual
 * function: the creator takes the liquidity back, or the sale quietly fails.
 * This reads the trading side the same way the rest of the project reads
 * structure: from public state, at one block, with no price service. The same
 * code answers for a past block, which is what lets benchmark/ score a token
 * as it looked before it failed.
 *
 * Every field is `null` when it could not be read. Null is never good news.
 */

import { RpcClient, ethCall, wordToAddress } from './rpc.js';
import { TRADE_PROBE_CODE, TRADE_PROBE_RUN } from './trade-probe.js';

const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const USDT = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const DAI = '0x6b175474e89094c44da98b954eedeac495271d0f';

const V2_FACTORY = '0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f';
const V2_ROUTER = '0x7a250d5630b4cf539739df2c5dacb4c659f2488d';
const V3_FACTORY = '0x1f98431c8ad98523631ae4a59f267346ea31f984';
const V3_ROUTER = '0xe592427a0aece92de3edee1f18e0157c05861564';
const V3_FEES = [100, 500, 3000, 10000];
const USDC_WETH_V2 = '0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc';

const QUOTES = [
  { address: WETH, decimals: 18, usd: false },
  { address: USDC, decimals: 6, usd: true },
  { address: USDT, decimals: 6, usd: true },
  { address: DAI, decimals: 18, usd: true },
];

/**
 * Holders of pool shares that nobody can use to withdraw the liquidity today:
 * the two burn addresses, and the lockers most launches use. A locker releases
 * the shares on a date this does not read.
 */
const LP_SECURED_BY = [
  '0x0000000000000000000000000000000000000000',
  '0x000000000000000000000000000000000000dead',
  '0x663a5c229c09b049e36dcc11a9b0d4a8eb9db214', // UNCX v2
  '0xe2fe530c047f2d85298b07d9333c05737f1435fb', // Team Finance
  '0x71b5759d73262fbb223956913ecf4ecc51057641', // PinkLock v2
  '0xdba68f07d1b7ca219f78ae8582c213d975c25caf', // UNCX v1
];

export interface MarketFacts {
  /** Block the reading was made at. Null when it was made at the latest block. */
  block: number | null;
  /** Null: the pools could not be looked up. False: none exists on Uniswap v2 or v3. */
  poolFound: boolean | null;
  pool: string | null;
  poolVersion: 2 | 3 | null;
  /** Twice the quote side of the deepest pool, in US dollars. */
  liquidityUsd: number | null;
  /** Share of a v2 pool's shares that are burned or in a known locker. Null on v3, where it cannot be read this way. */
  liquiditySecuredPct: number | null;
  /** Share of total supply sitting in that pool. The rest is in somebody's wallet. */
  supplyInPoolPct: number | null;
  poolAgeDays: number | null;
  /** Price change over the last 7 days. Null when the pool is younger. */
  priceChange7dPct: number | null;
  /** From the simulated purchase and sale. Null when it could not be run. */
  buyWorks: boolean | null;
  sellWorks: boolean | null;
  /** Share of the money lost by buying and selling straight back, pool fees included. */
  roundTripLossPct: number | null;
  /** What the token said when the sale failed. */
  sellFailure: string | null;
}

export const NO_MARKET_FACTS: MarketFacts = {
  block: null, poolFound: null, pool: null, poolVersion: null, liquidityUsd: null, liquiditySecuredPct: null,
  supplyInPoolPct: null, poolAgeDays: null, priceChange7dPct: null, buyWorks: null, sellWorks: null,
  roundTripLossPct: null, sellFailure: null,
};

const pad = (value: string | number): string =>
  (typeof value === 'number' ? value.toString(16) : value.replace(/^0x/, '')).toLowerCase().padStart(64, '0');
const wordAt = (data: string, index: number): bigint => BigInt('0x' + (data.slice(2 + index * 64, 66 + index * 64) || '0'));

/** One call, null when the contract has no answer. Transport failure throws. */
async function read(client: RpcClient, to: string, data: string): Promise<string | null> {
  const result = await ethCall(client, to, data);
  return result.ok && result.data.length >= 66 ? result.data : null;
}

const balanceOf = async (client: RpcClient, token: string, holder: string): Promise<bigint> => {
  const data = await read(client, token, '0x70a08231' + pad(holder));
  return data ? wordAt(data, 0) : 0n;
};

interface Pool {
  address: string;
  version: 2 | 3;
  fee: number;
  quote: (typeof QUOTES)[number];
  quoteBalance: bigint;
  usd: number;
}

async function ethPrice(client: RpcClient): Promise<number> {
  const data = await read(client, USDC_WETH_V2, '0x0902f1ac');
  if (!data) throw new Error('no ETH price');
  return Number(wordAt(data, 0)) / 1e6 / (Number(wordAt(data, 1)) / 1e18);
}

async function findPools(client: RpcClient, token: string, eth: number): Promise<Pool[]> {
  const lookups = QUOTES.filter((q) => q.address !== token.toLowerCase()).flatMap((quote) => [
    { quote, version: 2 as const, fee: 0, to: V2_FACTORY, data: '0xe6a43905' + pad(token) + pad(quote.address) },
    ...V3_FEES.map((fee) => ({
      quote, version: 3 as const, fee, to: V3_FACTORY, data: '0x1698ee82' + pad(token) + pad(quote.address) + pad(fee),
    })),
  ]);
  const pools = await Promise.all(
    lookups.map(async ({ quote, version, fee, to, data }): Promise<Pool | null> => {
      // The factory itself does not exist before its deployment, which reads as no answer.
      const address = wordToAddress(await read(client, to, data));
      if (!address) return null;
      const quoteBalance = await balanceOf(client, quote.address, address);
      const amount = Number(quoteBalance) / 10 ** quote.decimals;
      return { address, version, fee, quote, quoteBalance, usd: 2 * amount * (quote.usd ? 1 : eth) };
    })
  );
  return pools.filter((p): p is Pool => p !== null && p.usd > 0).sort((a, b) => b.usd - a.usd);
}

/** Token units per quote unit, as a ratio only ever compared with itself. */
async function priceRatio(client: RpcClient, token: string, pool: Pool): Promise<number | null> {
  if (pool.version === 2) {
    const [held, quote] = await Promise.all([balanceOf(client, token, pool.address), balanceOf(client, pool.quote.address, pool.address)]);
    return held === 0n || quote === 0n ? null : Number(quote) / Number(held);
  }
  const slot0 = await read(client, pool.address, '0x3850c7bd');
  if (!slot0) return null;
  const price = (Number(wordAt(slot0, 0)) / 2 ** 96) ** 2;
  if (price === 0) return null;
  return token.toLowerCase() < pool.quote.address ? price : 1 / price;
}

/** The first block with code at an address, by k-ary search. Needs an archive endpoint. */
async function createdAtBlock(archive: RpcClient, address: string, latest: number): Promise<number> {
  let low = 0;
  let high = latest;
  const WIDTH = 8;
  while (high - low > 300) {
    const step = (high - low) / WIDTH;
    const points = Array.from({ length: WIDTH - 1 }, (_, i) => Math.floor(low + step * (i + 1)));
    const exists = await Promise.all(
      points.map(async (block) => (await archive.call<string>('eth_getCode', [address, '0x' + block.toString(16)])).length > 2)
    );
    const first = exists.indexOf(true);
    const from = first === -1 ? points.length - 1 : first - 1;
    if (first !== -1) high = points[first]!;
    if (from >= 0) low = points[from]!;
  }
  return high;
}

const blockTime = async (client: RpcClient, tag: string): Promise<number> =>
  parseInt((await client.call<{ timestamp: string }>('eth_getBlockByNumber', [tag, false])).timestamp, 16);

/** The message inside Error(string) revert data, or null. */
function revertText(data: string): string | null {
  const hex = data.replace(/^0x/, '');
  if (!hex.startsWith('08c379a0')) return null;
  const length = parseInt(hex.slice(8 + 64, 8 + 128), 16) * 2;
  const text = Buffer.from(hex.slice(8 + 128, 8 + 128 + length), 'hex').toString('utf8').replace(/[^\x20-\x7e]/g, '');
  return text || null;
}

const PROBE_ADDRESS = '0x5afe6a7e00000000000000000000000000000b0b';
const PROBE_CALLER = '0x5afe6a7e00000000000000000000000000000a11';
const PROBE_WEI = 10n ** 16n;

type Trade = Pick<MarketFacts, 'buyWorks' | 'sellWorks' | 'roundTripLossPct' | 'sellFailure'>;

/** Buy 0.01 ETH of the token and sell it again, inside one read-only call. */
async function simulateTrade(client: RpcClient, token: string, pool: Pool): Promise<Trade> {
  const router = pool.version === 2 ? V2_ROUTER : V3_ROUTER;
  const data =
    TRADE_PROBE_RUN + pad(token) + pad(WETH) + pad(router) + pad(pool.fee) + pad('0x' + PROBE_WEI.toString(16));
  const out = await client.call<string>('eth_call', [
    { from: PROBE_CALLER, to: PROBE_ADDRESS, data, gas: '0x989680' },
    client.blockTag,
    { [PROBE_ADDRESS]: { code: TRADE_PROBE_CODE, balance: '0x' + (10n ** 18n).toString(16) } },
  ]);
  const stage = Number(wordAt(out, 0));
  const back = wordAt(out, 2);
  const reasonLength = Number(wordAt(out, 4)) * 2;
  const reason = revertText('0x' + out.slice(2 + 5 * 64, 2 + 5 * 64 + reasonLength));
  // A failed purchase says nothing about a sale: trading may simply not be open.
  if (stage === 0) return { buyWorks: false, sellWorks: null, roundTripLossPct: null, sellFailure: null };
  if (stage === 1) return { buyWorks: true, sellWorks: false, roundTripLossPct: 100, sellFailure: reason };
  const loss = 100 * (1 - Number(back) / Number(PROBE_WEI));
  return { buyWorks: true, sellWorks: true, roundTripLossPct: Math.max(0, round(loss)), sellFailure: null };
}

const round = (n: number): number => Math.round(n * 10) / 10;
const orNull = async <T>(work: Promise<T>): Promise<T | null> => work.catch(() => null);

/** `archive` may be the same client. It answers for past blocks: age and the price a week ago. */
export async function readEvmMarket(client: RpcClient, archive: RpcClient, token: string): Promise<MarketFacts> {
  const block = client.blockTag === 'latest' ? null : parseInt(client.blockTag, 16);
  const facts: MarketFacts = { ...NO_MARKET_FACTS, block };

  const eth = await orNull(ethPrice(client));
  if (eth === null) return facts;
  const pools = await orNull(findPools(client, token, eth));
  if (pools === null) return facts;
  const pool = pools[0];
  if (!pool) return { ...facts, poolFound: false };

  facts.poolFound = true;
  facts.pool = pool.address;
  facts.poolVersion = pool.version;
  facts.liquidityUsd = Math.round(pool.usd);

  const wethPool = pools.find((p) => p.quote.address === WETH);

  await Promise.all([
    orNull((async () => {
      const supply = await read(client, token, '0x18160ddd');
      if (!supply || wordAt(supply, 0) === 0n) return;
      const held = await balanceOf(client, token, pool.address);
      facts.supplyInPoolPct = round((100 * Number(held)) / Number(wordAt(supply, 0)));
    })()),
    orNull((async () => {
      if (pool.version !== 2) return;
      const supply = await read(client, pool.address, '0x18160ddd');
      if (!supply || wordAt(supply, 0) === 0n) return;
      const secured = await Promise.all(LP_SECURED_BY.map((holder) => balanceOf(client, pool.address, holder)));
      facts.liquiditySecuredPct = round((100 * Number(secured.reduce((a, b) => a + b, 0n))) / Number(wordAt(supply, 0)));
    })()),
    orNull((async () => {
      const latest = block ?? parseInt(await client.call<string>('eth_blockNumber', []), 16);
      const [created, now] = await Promise.all([createdAtBlock(archive, pool.address, latest), blockTime(client, client.blockTag)]);
      facts.poolAgeDays = round((now - (await blockTime(archive, '0x' + created.toString(16)))) / 86400);
      if (facts.poolAgeDays < 7) return;
      const weekAgo = archive.at(latest - 50_400);
      const [then, today] = await Promise.all([priceRatio(weekAgo, token, pool), priceRatio(client, token, pool)]);
      if (then && today) facts.priceChange7dPct = Math.round(100 * (today / then - 1));
    })()),
    orNull((async () => {
      if (wethPool) Object.assign(facts, await simulateTrade(client, token, wethPool));
    })()),
  ]);

  return facts;
}
