/**
 * keccak256 as Ethereum uses it, for turning a function signature into its
 * 4-byte selector. Selectors are derived rather than hand-copied as hex: a
 * wrong constant would match nothing and nobody would be told.
 *
 * This is not NIST SHA3-256, which pads differently and gives a different
 * digest. The tests lock it against published vectors.
 */

import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/** keccak256 of bytes given as hex, for ids built from ABI-encoded data. */
export function keccak256OfHex(hex: string): string {
  return '0x' + bytesToHex(keccak_256(hexToBytes(hex.replace(/^0x/, ''))));
}

/** keccak256 of a UTF-8 string, as lowercase hex with an 0x prefix. */
export function keccak256Hex(text: string): string {
  return '0x' + bytesToHex(keccak_256(utf8ToBytes(text)));
}

/**
 * The 4-byte selector for a Solidity function signature.
 *
 * The signature must be canonical: no argument names, no spaces, no aliases.
 * `transfer(address,uint256)`, never `transfer(address to, uint amount)`.
 */
export function selectorOf(signature: string): string {
  return keccak256Hex(signature).slice(0, 10);
}
