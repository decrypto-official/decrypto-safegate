import type { Chain } from './types.js';

export const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
export const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Why this string cannot be a token address on this chain, or null when it can. */
export function addressProblem(chain: Chain, address: string): string | null {
  if (chain === 'ethereum') {
    return EVM_ADDRESS.test(address)
      ? null
      : 'that does not look like an Ethereum address (expected 0x followed by 40 hex characters)';
  }
  return SOLANA_ADDRESS.test(address)
    ? null
    : 'that does not look like a Solana mint address (expected 32 to 44 base58 characters)';
}
