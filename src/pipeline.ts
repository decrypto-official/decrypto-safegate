/**
 * The pipeline. sources -> patterns -> signals -> registry -> scoring.
 *
 * All the I/O lives here so that scoring/model2.ts can stay pure.
 */

import { createHash } from 'node:crypto';
import type { Chain, DictionaryGap, GapScanStatus, MarketFacts, Observation, Score, UnverifiedReference } from './types.js';
import { RpcClient, ARCHIVE_EVM_ENDPOINTS, DEFAULT_EVM_ENDPOINTS, ethCall, ethGetCode, classifyCode, wordToAddress } from './sources/rpc.js';
import { readEvmMarket } from './sources/evm-market.js';
import { readSolanaMarket } from './sources/solana-market.js';
import { solanaClient, fetchMint, fetchTokenMetadata, type TokenMetaRecord } from './sources/solana.js';
import {
  loadPatterns,
  applyEvmPatterns,
  applySolanaPatterns,
  fillMissingCapabilities,
  settleEvmMetadataMutability,
  type EvmSurface,
  type Pattern,
} from './patterns/resolve.js';
import {
  findDictionaryGaps,
  implementationAddresses,
  extractSelectors,
  cloneTarget,
  delegates,
  isTokenCode,
  dispatchesUpgradeFunction,
  type ImplementationCode,
} from './patterns/selectors.js';
import { findExtensionGaps } from './patterns/extensions.js';
import { loadRegistry, findEntry, isStale } from './registry/lookup.js';
import { normalise, isPositive } from './signals/normalise.js';
import { score } from './scoring/model2.js';
import { UnscoreableAddressError } from './errors.js';

export { UnscoreableAddressError } from './errors.js';

export interface AnalyseOptions {
  evmEndpoints?: string[];
  solanaEndpoints?: string[];
  /** Ethereum only: read the token as it was at this block. */
  block?: number;
  /** Score without the registry. The benchmark does, because entries were written knowing the outcome. */
  ignoreRegistry?: boolean;
}

export async function analyse(chain: Chain, address: string, options: AnalyseOptions = {}): Promise<Score> {
  const patterns = await loadPatterns();
  const registry = await loadRegistry();
  const entry = options.ignoreRegistry ? null : findEntry(registry, chain, address);

  let observations: Observation[];
  let symbol: string | undefined;
  let name: string | undefined;
  const unverified: UnverifiedReference[] = [];
  let dictionaryGaps: DictionaryGap[] = [];
  let gapScan: GapScanStatus = 'not-applicable';
  let market: MarketFacts;

  if (chain === 'ethereum') {
    const client = new RpcClient({
      endpoints: options.evmEndpoints ?? (options.block === undefined ? DEFAULT_EVM_ENDPOINTS : ARCHIVE_EVM_ENDPOINTS),
      ...(options.block === undefined ? {} : { block: options.block }),
    });

    // Code first. An address with no contract scores 0 on every axis at full
    // coverage, because every probe reads "checked, nothing there". That is the
    // best-looking result the tool can print, so it must not be printed for a
    // wallet. If the code read itself fails we cannot tell, and proceed with
    // the gap scan marked failed, as before.
    const bytecode = await ethGetCode(client, address).catch(() => null);
    if (bytecode !== null) {
      const kind = classifyCode(bytecode);
      if (kind === 'none') {
        throw new UnscoreableAddressError(chain, address, 'no-code',
          `${address} has no contract code on Ethereum. It is a wallet or an unused address, not a token, so there is nothing to score.`);
      }
      if (kind === 'eip7702-delegation') {
        throw new UnscoreableAddressError(chain, address, 'eip7702-delegation',
          `${address} is a wallet carrying an EIP-7702 delegation, not a token contract, so there is nothing to score.`);
      }
    }

    const archive = new RpcClient({ endpoints: ARCHIVE_EVM_ENDPOINTS });
    const [patternReads, symbolRead, marketRead] = await Promise.all([
      applyEvmPatterns(client, address, patterns),
      readErc20Symbol(client, address),
      readEvmMarket(client, archive, address),
    ]);
    market = marketRead;

    symbol = symbolRead ?? entry?.symbol;
    name = entry?.name;

    // A proxy's bytecode dispatches its upgrade functions and nothing else;
    // the privileged surface is in the contract it delegates to. Read that too,
    // or a proxied token's gap scan is empty by construction.
    //
    // This runs before the capabilities are settled, because the dispatch
    // surface it produces is what decides metadata mutability.
    const { implementations, unread: implementationUnread } =
      bytecode === null ? { implementations: [], unread: true } : await readImplementations(client, address, bytecode, patterns, patternReads);

    const surface = evmSurface(bytecode, implementations, implementationUnread, patternReads);
    observations = fillMissingCapabilities(
      settleEvmMetadataMutability(patternReads, surface),
      'evm',
      patterns
    );

    if (bytecode === null) {
      gapScan = 'failed';
    } else {
      gapScan = implementationUnread ? 'failed' : 'ran';
      dictionaryGaps = findDictionaryGaps(bytecode, patterns, observations, implementations);
    }
  } else {
    const client = solanaClient(options.solanaEndpoints);
    const mint = await fetchMint(client, address);

    if (!mint.exists) {
      throw new UnscoreableAddressError(chain, address, 'no-account',
        `${address} has no account on Solana. Nothing exists at this address, so there is nothing to score.`);
    }
    if (mint.accountType !== 'mint') {
      const what =
        mint.accountType === 'account'
          ? 'a token holder account'
          : mint.accountType
            ? `a ${mint.accountType} account`
            : `an account owned by ${mint.programId || 'an unknown program'} that the node returned without parsing; Safegate reads only parsed token mints`;
      throw new UnscoreableAddressError(chain, address, 'not-a-mint',
        `${address} is ${what}, not a token mint, so there is nothing to score.`);
    }

    const marketRead = readSolanaMarket(client, address);

    // The metadata account is where name, symbol, URI and their update
    // authority live. A failed read stays UNKNOWN; a missing account is a
    // verified absence.
    let tokenMeta: TokenMetaRecord | null = null;
    try {
      tokenMeta = await fetchTokenMetadata(client, address);
    } catch {
      tokenMeta = null;
    }

    const patternReads = await applySolanaPatterns(
      mint.raw,
      tokenMeta ? (tokenMeta as unknown as Record<string, unknown>) : null,
      patterns
    );
    observations = fillMissingCapabilities(patternReads, 'solana', patterns, {
      legacySolanaMint: !mint.isToken2022,
    });
    market = await marketRead;

    symbol = entry?.symbol ?? tokenMeta?.symbol ?? undefined;
    name = entry?.name ?? tokenMeta?.name ?? undefined;

    // The Solana counterpart of the bytecode scan. A legacy Token mint counts
    // as scanned with no gaps: its whole privileged surface is the two
    // authorities the dictionary reads.
    gapScan = 'ran';
    dictionaryGaps = findExtensionGaps(mint.raw, patterns, observations);

    // The public RPC refuses getTokenLargestAccounts, so this is never ours.
    unverified.push({
      label: 'Holder concentration',
      value: market.topHoldersPct === null ? null : `${market.topHoldersPct}% held by the ten largest`,
      source: 'rugcheck',
      caveat:
        'The public Solana RPC refuses the call this needs, so the figure is RugCheck\u2019s and has not been ' +
        'independently confirmed by Safegate. It feeds the verdict and never the three axes.',
    });
  }

  const { signals, disagreements } = normalise(observations, entry);

  if (entry && isStale(entry)) {
    unverified.push({
      label: 'Registry entry',
      value: entry.id,
      source: 'onchain',
      caveat:
        `The registry entry for this token passed its review date (${entry.reviewDue}). ` +
        `It no longer grants expected-capability status, and the token is scored on structure alone.`,
    });
  }

  return score({
    chain,
    address,
    ...(symbol ? { symbol } : {}),
    ...(name ? { name } : {}),
    signals,
    disagreements,
    unverified,
    registryEntry: entry
      ? { id: entry.id, archetype: entry.archetype, approvedBy: entry.approvedBy, verifiedAt: entry.verifiedAt }
      : null,
    inputSnapshotHash: snapshotHash(observations),
    computedAt: new Date().toISOString(),
    dictionaryGaps,
    gapScan,
    market,
  });
}

/**
 * The contract's complete dispatch surface, or undefined if it is not complete.
 *
 * It has a hole when `readImplementations` says so, and when an upgradeability
 * probe could not be made. A throttled `eth_getStorageAt` records
 * `value: undefined`, which is not a slot that read zero, and treating the two
 * alike lets a rate limit publish "its bytecode cannot be replaced" about a proxy.
 *
 * `bytecodeFixed` is deliberately pessimistic: being wrong in that direction
 * only costs coverage, while being wrong in the other publishes a clean reading
 * of a token that can rewrite itself.
 */
function evmSurface(
  bytecode: string | null,
  implementations: ImplementationCode[],
  implementationUnread: boolean,
  patternReads: Observation[]
): EvmSurface | undefined {
  if (bytecode === null || implementationUnread) return undefined;

  // An upgradeability probe that could not be made leaves us unable to say
  // whether the code can move, so nothing may be concluded from its silence.
  const upgradeabilityUnread = patternReads.some(
    (o) => o.capability === 'upgradeability' && o.value === undefined
  );
  if (upgradeabilityUnread) return undefined;

  const selectors = new Set<string>(extractSelectors(bytecode));
  for (const impl of implementations) {
    for (const selector of extractSelectors(impl.bytecode)) selectors.add(selector);
  }

  const upgradeable =
    implementations.some((impl) => !impl.permanent) ||
    patternReads.some((o) => o.capability === 'upgradeability' && isPositive(o.value)) ||
    dispatchesUpgradeFunction(selectors);

  return { selectors, bytecodeFixed: !upgradeable };
}

/**
 * The code that runs behind a token, wherever the token says it is.
 *
 * `unread` when some of it could not be read, or when none of what was read is a
 * token's code: the contract forwards to somewhere we could not find, and a scan
 * of the forwarder must not pass for a scan of the token.
 */
async function readImplementations(
  client: RpcClient,
  token: string,
  bytecode: string,
  patterns: Pattern[],
  patternReads: Observation[]
): Promise<{ implementations: ImplementationCode[]; unread: boolean }> {
  const implementations: ImplementationCode[] = [];
  let unread = false;
  const follow = async (address: string): Promise<string | null> => {
    const code = await ethGetCode(client, address).catch(() => null);
    if (code === null) unread = true;
    else implementations.push({ address, bytecode: code });
    return code;
  };

  // First, and alone: nothing in a clone but its target ever runs, so what its
  // trailing data looks like must not count.
  const clone = cloneTarget(bytecode);
  if (clone) {
    const code = await follow(clone);
    if (code !== null) implementations[0]!.permanent = !delegates(code);
  } else {
    for (const address of implementationAddresses(patterns, patternReads)) await follow(address);
  }

  const codes = (): string[] => [...(clone ? [] : [bytecode]), ...implementations.map((i) => i.bytecode)];
  if (!clone && !codes().some(isTokenCode)) {
    // A beacon holds the address of the code, for many proxies at once.
    const beacon = patternReads.find((o) => o.patternId === 'proxy-beacon' && isPositive(o.value))?.value;
    const answer = typeof beacon === 'string' ? await ethCall(client, beacon, '0x5c60da1b').catch(() => null) : null;
    const address = answer?.ok ? wordToAddress(answer.data) : null;
    if (address) await follow(address);
  }
  if (!codes().some(isTokenCode)) unread = true;

  // Recent Vyper keeps function names in a table that our scan cannot see. The sign:
  // the token answers a function that is nowhere in the code we scanned.
  const TOTAL_SUPPLY = '0x18160ddd';
  if (!unread && !codes().some((code) => extractSelectors(code).has(TOTAL_SUPPLY))) {
    const answer = await ethCall(client, token, TOTAL_SUPPLY).catch(() => null);
    unread = answer === null || (answer.ok && answer.data.length >= 66);
  }
  return { implementations, unread };
}

/**
 * The input snapshot hash, recomputable by anyone from the observations in
 * the published score.
 *
 * Canonical form: every on-chain observation as
 * `[capability, patternId or null, value]`, where a value that could not be
 * read is the string "unavailable", sorted by capability then pattern id,
 * JSON-serialised, SHA-256, first 32 hex characters. The same rule on both
 * chains. Timestamps and method notes are excluded so two reads of an
 * unchanged contract hash identically.
 */
export function snapshotHash(observations: Observation[]): string {
  const canonical = observations
    .filter((o) => o.source === 'onchain')
    .map((o) => [o.capability, o.patternId ?? null, o.value === undefined ? 'unavailable' : o.value] as const)
    .sort((a, b) => a[0].localeCompare(b[0]) || String(a[1]).localeCompare(String(b[1])));
  return 'sha256:' + createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 32);
}

/** symbol() = 0x95d89b41. Handles both the string and the older bytes32 encoding (MKR). */
async function readErc20Symbol(client: RpcClient, address: string): Promise<string | undefined> {
  try {
    const result = await ethCall(client, address, '0x95d89b41');
    if (!result.ok) return undefined;
    return decodeSymbol(result.data);
  } catch {
    return undefined;
  }
}

/** Decode the return data of symbol(): a dynamic string, or a bytes32 on older contracts. */
export function decodeSymbol(data: string): string | undefined {
  const hex = data.replace(/^0x/, '');
  if (hex.length === 0) return undefined;
  if (hex.length === 64) {
    const text = Buffer.from(hex, 'hex').toString('utf8').replace(/\0+$/, '');
    return text || undefined;
  }
  const offset = parseInt(hex.slice(0, 64), 16) * 2;
  const length = parseInt(hex.slice(offset, offset + 64), 16) * 2;
  if (!Number.isFinite(offset) || !Number.isFinite(length) || length > hex.length) return undefined;
  const text = Buffer.from(hex.slice(offset + 64, offset + 64 + length), 'hex').toString('utf8');
  return text || undefined;
}
