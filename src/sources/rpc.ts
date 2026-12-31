/**
 * Minimal JSON-RPC client with endpoint failover.
 *
 * Two kinds of error come back from a JSON-RPC call and they mean opposite
 * things. An execution revert is an answer: the contract has no such function.
 * Anything else (rate limit, timeout, method not found, internal error) is the
 * endpoint failing to answer. Treating both as reverts turns a throttled
 * endpoint into "checked, not there" on every probe.
 */

export interface RpcConfig {
  endpoints: string[];
  timeoutMs?: number;
  /** Read Ethereum as of this block instead of the latest. Needs an archive endpoint. */
  block?: number;
}

/**
 * Order is preference order. Each endpoint must answer `eth_call`,
 * `eth_getCode` and `eth_getStorageAt`: one that refuses any of them is not a
 * fallback, and nothing reports the loss. `npm run test:live` checks each one.
 */
export const DEFAULT_EVM_ENDPOINTS = [
  'https://ethereum-rpc.publicnode.com',
  'https://eth.drpc.org',
  'https://rpc.mevblocker.io',
  'https://cloudflare-eth.com',
];

/** Endpoints that answer for any past block, without a key. Checked 2026-12-28. */
export const ARCHIVE_EVM_ENDPOINTS = [
  'https://eth.drpc.org',
  'https://cloudflare-eth.com',
  'https://eth-mainnet.public.blastapi.io',
  'https://eth-pokt.nodies.app',
  'https://rpc.mevblocker.io',
];

export const DEFAULT_SOLANA_ENDPOINTS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana-rpc.publicnode.com',
];

/** `revert`: the contract answered by reverting. `rpc`: no endpoint could answer. */
export type RpcErrorKind = 'revert' | 'rpc';

export class RpcError extends Error {
  constructor(
    message: string,
    readonly kind: RpcErrorKind,
    readonly endpoint?: string,
    readonly code?: number
  ) {
    super(message);
    this.name = 'RpcError';
  }
}

/**
 * Whether a JSON-RPC error object is an EVM execution revert.
 *
 * Geth-family nodes use code 3 with "execution reverted". Some others use
 * -32000 with a message containing "revert".
 *
 * Many contracts from 2017 and earlier have no revert. They refuse a call by jumping nowhere or
 * running the opcode reserved for being invalid, and nodes report just that. It is
 * the contract's answer, the same from every node, so asking the next one only
 * wastes the reader's time. No other "invalid opcode" counts: a node that has missed
 * an upgrade says that about an opcode it does not know.
 *
 * Everything else is transport.
 */
export function isRevertError(code?: number, message?: string): boolean {
  if (code === 3) return true;
  return typeof message === 'string' && /revert|invalid ?jump|invalid opcode: (INVALID|opcode 0xfe)|InvalidFEOpcode/i.test(message);
}

export class RpcClient {
  private endpoints: string[];
  private readonly timeoutMs: number;
  /** The block tag every state read uses. */
  readonly blockTag: string;

  constructor(config: RpcConfig) {
    if (config.endpoints.length === 0) throw new Error('RpcClient needs at least one endpoint');
    this.endpoints = [...config.endpoints];
    this.timeoutMs = config.timeoutMs ?? 15_000;
    this.blockTag = config.block === undefined ? 'latest' : '0x' + config.block.toString(16);
  }

  /**
   * Try each endpoint in turn. Returns the first success.
   * A revert is returned immediately as an RpcError of kind 'revert'.
   * Any other failure moves to the next endpoint; if all fail, kind 'rpc'.
   */
  async call<T = unknown>(method: string, params: unknown[]): Promise<T> {
    const failures: string[] = [];

    // A copy: a failure reorders the list, and one score makes about twenty
    // reads. Waiting out a hung endpoint on each would outlast the request.
    for (const endpoint of [...this.endpoints]) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        let response: Response;
        try {
          response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        if (!response.ok) {
          failures.push(`${endpoint}: HTTP ${response.status}`);
          this.demote(endpoint);
          continue;
        }

        const text = await response.text();
        let body: { result?: T; error?: { code?: number; message?: string } };
        try {
          body = JSON.parse(text);
        } catch {
          failures.push(`${endpoint}: non-JSON response (${text.slice(0, 60)})`);
          continue;
        }

        if (body.error) {
          if (isRevertError(body.error.code, body.error.message)) {
            throw new RpcError(body.error.message ?? 'execution reverted', 'revert', endpoint, body.error.code);
          }
          failures.push(`${endpoint}: rpc error ${body.error.code ?? '?'} ${body.error.message ?? ''}`.trim());
          continue;
        }

        return body.result as T;
      } catch (err) {
        if (err instanceof RpcError) throw err;
        failures.push(`${endpoint}: ${(err as Error).message}`);
        this.demote(endpoint);
      }
    }

    throw new RpcError(`all endpoints failed: ${failures.join('; ')}`, 'rpc');
  }

  /** The same endpoints, reading a different block. */
  at(block: number): RpcClient {
    return new RpcClient({ endpoints: this.endpoints, timeoutMs: this.timeoutMs, block });
  }

  /** Try this endpoint last from now on. */
  private demote(endpoint: string): void {
    this.endpoints = [...this.endpoints.filter((e) => e !== endpoint), endpoint];
  }
}

/**
 * eth_call that treats a revert as a value, because a revert IS information.
 * `data` is the full calldata: selector plus any ABI-encoded arguments.
 * Transport failures propagate so the caller records "could not look".
 */
export async function ethCall(
  client: RpcClient,
  to: string,
  data: string
): Promise<{ ok: true; data: string } | { ok: false; reverted: true; message: string }> {
  try {
    const result = await client.call<string>('eth_call', [{ to, data }, client.blockTag]);
    return { ok: true, data: result };
  } catch (err) {
    if (err instanceof RpcError && err.kind === 'revert') {
      return { ok: false, reverted: true, message: err.message };
    }
    throw err;
  }
}

export async function ethGetStorageAt(client: RpcClient, address: string, slot: string): Promise<string> {
  return client.call<string>('eth_getStorageAt', [address, slot, client.blockTag]);
}

export async function ethGetCode(client: RpcClient, address: string): Promise<string> {
  return client.call<string>('eth_getCode', [address, client.blockTag]);
}

/**
 * What kind of thing sits at an EVM address, from its code.
 *
 * `none`: no code, an externally owned account or nothing at all.
 * `eip7702-delegation`: the 23-byte designator (0xef0100 + address) that an
 * EOA carries after delegating under EIP-7702. Not a token contract.
 * `contract`: anything else.
 */
export type CodeKind = 'none' | 'eip7702-delegation' | 'contract';

export function classifyCode(code: string | null | undefined): CodeKind {
  const clean = (code ?? '').replace(/^0x/, '').toLowerCase();
  if (clean.length === 0) return 'none';
  if (/^ef0100[0-9a-f]{40}$/.test(clean)) return 'eip7702-delegation';
  return 'contract';
}

/** A 32-byte word holds an address in its low 20 bytes. Zero means unset. */
export function wordToAddress(word: string | null | undefined): string | null {
  if (!word || word === '0x') return null;
  const clean = word.replace(/^0x/, '').padStart(64, '0');
  const addr = '0x' + clean.slice(24);
  return /^0x0{40}$/.test(addr) ? null : addr;
}

/** Addresses that mean "deliberately discarded" rather than "someone controls this". */
const BURN_ADDRESSES = new Set([
  '0x0000000000000000000000000000000000000000',
  '0x000000000000000000000000000000000000dead',
]);

export function isBurnAddress(addr: string | null): boolean {
  return addr === null || BURN_ADDRESSES.has(addr.toLowerCase());
}
