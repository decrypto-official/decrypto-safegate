/**
 * Whether an Ethereum token can actually be traded, read from the chain.
 *
 * What a contract allows is half the question. Most rug pulls need no unusual
 * function: the creator takes the liquidity back, or the sale quietly fails.
 * This reads the trading side the same way the rest of the project reads
 * structure: from public state, at one block. The same code answers for a past
 * block, which is what lets benchmark/ score a token as it looked before it
 * failed.
 *
 * One thing is not on the chain: a list of a token's Uniswap v4 pools. For the
 * latest block DexScreener supplies their ids, and every figure is then read
 * from the pool itself. It also tells us how large the pools are that we cannot
 * read, so that we never call a token empty when its money is elsewhere.
 *
 * Every field is `null` when it could not be read. Null is never good news.
 */

import { RpcClient, RpcError, ethCall, wordToAddress } from './rpc.js';
import { NO_MARKET_FACTS, type MarketFacts } from '../types.js';
import { LIMITS } from '../scoring/verdict.js';
import { TRADE_PROBE_CODE, TRADE_PROBE_RUN } from './trade-probe.js';
import { UNLOCK_PROBE_CODE, UNLOCK_PROBE_DEPTH, UNLOCK_PROBE_TRADE } from './unlock-probe.js';
import { ageOf, listedPools, listsLargerPool } from './dexscreener.js';
import { keccak256OfHex } from './keccak.js';

const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const USDT = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const DAI = '0x6b175474e89094c44da98b954eedeac495271d0f';

const V2_FACTORY = '0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f';
const V2_ROUTER = '0x7a250d5630b4cf539739df2c5dacb4c659f2488d';
const V3_FACTORY = '0x1f98431c8ad98523631ae4a59f267346ea31f984';
const V3_ROUTER = '0xe592427a0aece92de3edee1f18e0157c05861564';
const V3_FEES = [100, 500, 3000, 10000];
/** Native ETH has no contract. Uniswap v4 writes it as the zero address. */
const ETH = '0x0000000000000000000000000000000000000000';
const V4_MANAGER = '0x000000000004444c5dc75cb358380d2e3de08a90';
const V4_STATE_VIEW = '0x7ffe42c4a5deea5b0fec41c94c136cf115597227';
/** Just inside the range of prices Uniswap allows. */
const V4_MIN_PRICE = 4295128740n;
const V4_MAX_PRICE = 1461446703485210103287273052203988822378723970341n;
const V4_POSITIONS = '0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e';
/** The fee and tick spacing pairs the Uniswap app offers. */
const V4_STANDARD: Array<[fee: number, tickSpacing: number]> = [[100, 1], [500, 10], [3000, 60], [10000, 200]];
const USDC_WETH_V2 = '0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc';

const QUOTES = [
  { address: ETH, decimals: 18, usd: false },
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
  /** The pool's contract, or on v4 its 32-byte id: v4 keeps every pool in one contract. */
  address: string;
  version: 2 | 3 | 4;
  fee: number;
  tickSpacing: number;
  hooks: string;
  quote: (typeof QUOTES)[number];
  usd: number;
}

async function ethPrice(client: RpcClient): Promise<number> {
  const data = await read(client, USDC_WETH_V2, '0x0902f1ac');
  if (!data) throw new Error('no ETH price');
  return Number(wordAt(data, 0)) / 1e6 / (Number(wordAt(data, 1)) / 1e18);
}

async function findPools(client: RpcClient, token: string, eth: number): Promise<Pool[]> {
  const lookups = QUOTES.filter((q) => q.address !== token.toLowerCase() && q.address !== ETH).flatMap((quote) => [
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
      return { address, version, fee, tickSpacing: 0, hooks: ETH, quote, usd: 2 * amount * (quote.usd ? 1 : eth) };
    })
  );
  return pools.filter((p): p is Pool => p !== null && p.usd > 0).sort((a, b) => b.usd - a.usd);
}

interface V4Key {
  currency0: string;
  currency1: string;
  fee: number;
  tickSpacing: number;
  hooks: string;
}

const v4Id = (key: V4Key): string =>
  keccak256OfHex(pad(key.currency0) + pad(key.currency1) + pad(key.fee) + pad(key.tickSpacing) + pad(key.hooks));

/** The settings behind a v4 pool id. Known only to the position contract, and only if a position was opened through it. */
async function v4KeyOf(client: RpcClient, id: string): Promise<V4Key | null> {
  const data = await read(client, V4_POSITIONS, '0x86b6be7d' + id.slice(2, 52).padEnd(64, '0'));
  if (!data) return null;
  const address = (index: number): string => '0x' + data.slice(2 + index * 64 + 24, 66 + index * 64).toLowerCase();
  const key = {
    currency0: address(0), currency1: address(1),
    fee: Number(wordAt(data, 2)), tickSpacing: Number(wordAt(data, 3)), hooks: address(4),
  };
  // An unknown id answers with zeros. Hashing the answer catches that and anything else.
  return v4Id(key) === id ? key : null;
}

/**
 * Can code attached to this v4 pool change or stop a trade? Uniswap writes what a
 * hook may do into the last bits of its address: 0xcc covers before and after a
 * swap. A fee of 0x800000 means the hook sets the fee.
 */
const canInterfere = (pool: Pool): boolean =>
  pool.hooks !== ETH && ((parseInt(pool.hooks.slice(-2), 16) & 0xcc) !== 0 || pool.fee === 0x800000);

/** The price a v4 pool stands at, as Uniswap stores it. Null when there is no such pool. */
async function v4SqrtPrice(client: RpcClient, id: string): Promise<bigint | null> {
  const slot0 = await read(client, V4_STATE_VIEW, '0xc815641c' + pad(id));
  const price = slot0 ? wordAt(slot0, 0) : 0n;
  return price === 0n ? null : price;
}

/** Uniswap v4 pools with money in them: the standard ones by computing their ids, others from the ids given. */
async function findV4Pools(client: RpcClient, token: string, eth: number, ids: string[]): Promise<Pool[]> {
  const self = token.toLowerCase();
  const standard = QUOTES.filter((q) => q.address !== self).flatMap((quote) =>
    V4_STANDARD.map(([fee, tickSpacing]): V4Key => {
      const [currency0, currency1] = [self, quote.address].sort() as [string, string];
      return { currency0, currency1, fee, tickSpacing, hooks: ETH };
    })
  );
  const known = new Set(standard.map(v4Id));
  const others = await Promise.all(ids.filter((id) => !known.has(id)).map((id) => v4KeyOf(client, id)));
  const keys = [...standard, ...others.filter((k): k is V4Key => k !== null)];

  const pools = await Promise.all(
    keys.map(async (key): Promise<Pool | null> => {
      const quote = QUOTES.find((q) => q.address === (key.currency0 === self ? key.currency1 : key.currency0));
      if (!quote) return null;
      const id = v4Id(key);
      const price = await v4SqrtPrice(client, id);
      if (price === null) return null;
      const pool: Pool = { address: id, version: 4, fee: key.fee, tickSpacing: key.tickSpacing, hooks: key.hooks, quote, usd: 0 };
      // What it pays for selling until the price has fallen a hundredfold.
      const limit = key.currency0 === self ? max(price / 10n, V4_MIN_PRICE) : min(price * 10n, V4_MAX_PRICE);
      const out = await probe(client, pool, () => UNLOCK_PROBE_DEPTH + poolArgs(token, pool) + pad('0x' + limit.toString(16)));
      const amount = out ? Number(wordAt(out, 0)) / 10 ** quote.decimals : 0;
      return { ...pool, usd: 2 * amount * (quote.usd ? 1 : eth) };
    })
  );
  return pools.filter((p): p is Pool => p !== null && p.usd > 0);
}

/** What one token is worth in the other coin. A ratio, only ever compared with itself at another block. */
async function priceRatio(client: RpcClient, token: string, pool: Pool): Promise<number | null> {
  if (pool.version === 2) {
    const [held, quote] = await Promise.all([balanceOf(client, token, pool.address), balanceOf(client, pool.quote.address, pool.address)]);
    return held === 0n || quote === 0n ? null : Number(quote) / Number(held);
  }
  let root: bigint | null;
  if (pool.version === 4) {
    root = await v4SqrtPrice(client, pool.address);
  } else {
    const slot0 = await read(client, pool.address, '0x3850c7bd');
    root = slot0 ? wordAt(slot0, 0) : null;
  }
  if (!root) return null;
  const price = (Number(root) / 2 ** 96) ** 2;
  return token.toLowerCase() < pool.quote.address ? price : 1 / price;
}

/** The first block a pool exists at, by k-ary search. Needs an archive endpoint. */
async function createdAtBlock(archive: RpcClient, pool: Pool, latest: number): Promise<number> {
  const existsAt = async (block: number): Promise<boolean> =>
    pool.version === 4
      ? (await v4SqrtPrice(archive.at(block), pool.address)) !== null
      : (await archive.call<string>('eth_getCode', [pool.address, '0x' + block.toString(16)])).length > 2;
  let low = 0;
  let high = latest;
  const WIDTH = 8;
  while (high - low > 300) {
    const step = (high - low) / WIDTH;
    const points = Array.from({ length: WIDTH - 1 }, (_, i) => Math.floor(low + step * (i + 1)));
    const exists = await Promise.all(points.map(existsAt));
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
  // The token's author wrote this. It is kept short here and out of the verdict.
  return text.slice(0, 80) || null;
}

/** Uniswap's own router for v4 pools. Real v4 trades come from here, so ours do too. */
const UNIVERSAL_ROUTER = '0x66a9893cc07d91d95644aedd05d03f95e1dba8af';

/**
 * Three strangers for a pretend trade: our contract, who calls it, and who holds the
 * tokens in between. New ones every time, or a token could let exactly these sell.
 * Fixed for a past block, whose readings are recorded and must come out the same.
 */
const strangers = (client: RpcClient): { at: string; from: string; holder: string } => {
  if (client.blockTag !== 'latest') {
    const fixed = (end: string): string => '0x5afe6a7e' + end.padStart(32, '0');
    return { at: fixed('b0b'), from: fixed('a11'), holder: fixed('c0c') };
  }
  const random = (): string => '0x' + Buffer.from(crypto.getRandomValues(new Uint8Array(20))).toString('hex');
  return { at: random(), from: random(), holder: random() };
};
const PROBE_WEI = 10n ** 16n;

type Trade = Pick<MarketFacts, 'buyWorks' | 'sellWorks' | 'roundTripLossPct' | 'sellFailure'>;

/** The Pool argument of unlock-probe.sol. */
const poolArgs = (token: string, pool: Pool): string =>
  pad(token) + pad(pool.quote.address) + pad(pool.version) + pad(pool.version === 2 ? V2_ROUTER : V3_ROUTER) +
  pad(pool.fee) + pad(pool.tickSpacing) + pad(pool.hooks);

/** Ask the node to run unlock-probe.sol. Null when it reverts, as it does before Uniswap v4 existed. */
async function probe(client: RpcClient, pool: Pool, data: (holder: string) => string): Promise<string | null> {
  const { at: stranger, from, holder } = strangers(client);
  const at = pool.version === 4 ? UNIVERSAL_ROUTER : stranger;
  try {
    const out = await client.call<string>('eth_call', [
      { from, to: at, data: data(holder), gas: '0x1c9c380' },
      client.blockTag,
      { [at]: { code: UNLOCK_PROBE_CODE }, [holder]: { code: UNLOCK_PROBE_CODE } },
    ]);
    return out.length >= 66 ? out : null;
  } catch (err) {
    if (err instanceof RpcError && err.kind === 'revert') return null;
    throw err;
  }
}

/**
 * Buy a little of the token and sell it again, inside one read-only call.
 * About $30 worth: enough to be a real trade, too little to move a real pool.
 */
async function simulateTrade(client: RpcClient, token: string, pool: Pool): Promise<Trade | null> {
  let out: string | null;
  const spend = pool.quote.usd ? 30n * 10n ** BigInt(pool.quote.decimals) : PROBE_WEI;
  if (pool.quote.address === WETH && pool.version !== 4) {
    const router = pool.version === 2 ? V2_ROUTER : V3_ROUTER;
    const data = TRADE_PROBE_RUN + pad(token) + pad(WETH) + pad(router) + pad(pool.fee) + pad('0x' + spend.toString(16));
    const { at, from } = strangers(client);
    out = await client.call<string>('eth_call', [
      { from, to: at, data, gas: '0x989680' },
      client.blockTag,
      { [at]: { code: TRADE_PROBE_CODE, balance: '0x' + (10n ** 18n).toString(16) } },
    ]);
  } else {
    out = await probe(client, pool, (holder) => UNLOCK_PROBE_TRADE + poolArgs(token, pool) + pad('0x' + spend.toString(16)) + pad(holder));
  }
  if (!out) return null;

  const stage = Number(wordAt(out, 0));
  const back = wordAt(out, 2);
  const reasonLength = Number(wordAt(out, 4)) * 2;
  const reason = revertText('0x' + out.slice(2 + 5 * 64, 2 + 5 * 64 + reasonLength));
  // A failed purchase says nothing about a sale: trading may simply not be open.
  if (stage === 0) return { buyWorks: false, sellWorks: null, roundTripLossPct: null, sellFailure: null };
  if (stage === 1) return { buyWorks: true, sellWorks: false, roundTripLossPct: 100, sellFailure: reason };
  const loss = 100 * (1 - Number(back) / Number(spend));
  return { buyWorks: true, sellWorks: true, roundTripLossPct: Math.max(0, round(loss)), sellFailure: null };
}

const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const max = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const round = (n: number): number => Math.round(n * 10) / 10;
const orNull = async <T>(work: Promise<T>): Promise<T | null> => work.catch(() => null);

/**
 * `archive` may be the same client. It answers for past blocks: age and the
 * price a week ago. After `deadlineMs` this returns what has been read so far,
 * so that slow archive nodes cost the verdict and not the whole report.
 */
export async function readEvmMarket(
  client: RpcClient,
  archive: RpcClient,
  token: string,
  deadlineMs = 25_000
): Promise<MarketFacts> {
  const block = client.blockTag === 'latest' ? null : parseInt(client.blockTag, 16);
  const facts: MarketFacts = { ...NO_MARKET_FACTS, block, sources: ['onchain'] };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => (timer = setTimeout(resolve, deadlineMs)));
  await Promise.race([fill(facts, client, archive, token), deadline]);
  clearTimeout(timer);
  // A copy, because a read that finishes late still writes to the original.
  return { ...facts };
}

async function fill(facts: MarketFacts, client: RpcClient, archive: RpcClient, token: string): Promise<void> {

  // Never for a past block: today's list would tell the benchmark the future.
  const listing = facts.block === null ? listedPools('ethereum', token) : Promise.resolve(null);

  const eth = await orNull(ethPrice(client));
  if (eth === null) return;
  const listed = await listing;
  if (listed) facts.sources.push('dexscreener');
  const v4Ids = (listed ?? []).filter((p) => p.isUniswapV4).slice(0, 12).map((p) => p.id);

  const [classic, v4] = await Promise.all([orNull(findPools(client, token, eth)), orNull(findV4Pools(client, token, eth, v4Ids))]);
  if (classic === null || v4 === null) return;
  const pools = [...classic, ...v4].sort((a, b) => b.usd - a.usd);

  const ours = new Set(pools.map((p) => p.address));
  const elsewhere = (listed ?? []).filter((p) => !ours.has(p.id));
  if (listed) {
    facts.largestUnreadPoolUsd = Math.round(Math.max(0, ...elsewhere.map((p) => p.usd ?? 0)));
    // About to call it empty. Is there a pool that we could not put a figure on?
    if (Math.max(facts.largestUnreadPoolUsd, pools[0]?.usd ?? 0) < LIMITS.deadPoolUsd) {
      facts.unvaluedPool = elsewhere.some((p) => p.usd === null && (p.claimedUsd ?? 0) >= LIMITS.deadPoolUsd);
      if (!facts.unvaluedPool) {
        const known = new Set([...ours, ...elsewhere.filter((p) => p.claimedUsd !== null).map((p) => p.id)]);
        facts.unvaluedPool = await listsLargerPool(token, known, LIMITS.deadPoolUsd);
        if (facts.unvaluedPool !== null) facts.sources.push('geckoterminal');
      }
    }
  }

  const pool = pools[0];
  if (!pool) {
    facts.poolFound = false;
    facts.poolAgeDays = ageOf(listed ?? []);
    return;
  }

  facts.poolFound = true;
  facts.pool = pool.address;
  facts.liquidityUsd = Math.round(pool.usd);
  facts.poolHasHook = canInterfere(pool);

  // Only for past blocks, see below, and only one with real money in it: in a
  // dust pool even 0.01 ETH moves the price, and the token would be blamed.
  const wethPool = pools.find((p) => p.quote.address === WETH && p.version !== 4 && (p === pool || p.usd >= 10_000));

  await Promise.all([
    orNull((async () => {
      const supply = await read(client, token, '0x18160ddd');
      if (!supply || wordAt(supply, 0) === 0n) return;
      const held = await balanceOf(client, token, pool.version === 4 ? V4_MANAGER : pool.address);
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
      const latest = facts.block ?? parseInt(await client.call<string>('eth_blockNumber', []), 16);
      // The oldest pool with real money in it, not the deepest: an established
      // token that moved its liquidity last week is not a new token. Listed
      // pools count too, wherever they are.
      const funded = [pool, ...pools.slice(1, 4).filter((p) => p.usd >= 1000)];
      const [births, now] = await Promise.all([
        Promise.all(funded.map((p) => createdAtBlock(archive, p, latest))),
        blockTime(client, client.blockTag),
      ]);
      const created = Math.min(...births);
      const ownAge = round((now - (await blockTime(archive, '0x' + created.toString(16)))) / 86400);
      facts.poolAgeDays = Math.max(ownAge, ageOf(listed ?? []) ?? 0);
      if (ownAge < 7) return;
      const weekAgo = archive.at(latest - 50_400);
      const [then, today] = await Promise.all([priceRatio(weekAgo, token, pool), priceRatio(client, token, pool)]);
      if (then && today) facts.priceChange7dPct = Math.round(100 * (today / then - 1));
    })()),
    orNull((async () => {
      // Only in the token's main pool. A side pool can fail for reasons of its
      // own: stETH cannot be sold on Uniswap v3 and trades freely on Curve.
      if ((facts.largestUnreadPoolUsd ?? 0) > pool.usd) return;
      let trade = await orNull(simulateTrade(client, token, pool));
      // unlock-probe.sol cannot run at a block before Uniswap v4 existed.
      if (!trade && facts.block !== null && wethPool) trade = await simulateTrade(client, token, wethPool);
      if (trade) Object.assign(facts, trade);
    })()),
  ]);
}
