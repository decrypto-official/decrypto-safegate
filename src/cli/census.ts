#!/usr/bin/env node
/**
 * How often does the dictionary fall short on the registry's own tokens?
 *
 * Walks the registry and reports the dictionary gaps found per token. A
 * measuring instrument, not a gate: a token with gaps is data, so this exits 0
 * whatever it finds. Needs live RPC.
 *
 *   npm run census            readable table
 *   npm run census -- --json  machine-readable, for diffing across runs
 */

import { loadRegistry } from '../registry/lookup.js';
import { analyse } from '../pipeline.js';
import type { Capability, GapScanStatus } from '../types.js';
import { RESET, DIM, BOLD, RED, YELLOW, GREEN, runIfEntry } from './terminal.js';

/** Politeness gap between tokens. Public endpoints rate limit, and a census is bursty. */
const PAUSE_MS = 400;

export interface TokenCensus {
  id: string;
  chain: string;
  symbol: string;
  gapScan: GapScanStatus | 'error';
  gapCount: number;
  /**
   * `unclassified` is not a capability. It marks a Token-2022 extension this
   * dictionary has never mapped, which is a finding in its own right and must
   * not be quietly folded into one of the seven real capabilities.
   */
  capabilities: (Capability | 'unclassified')[];
  signatures: string[];
  /** Present only when the token could not be read at all. */
  error?: string;
}

export interface CensusSummary {
  tokens: number;
  scanned: number;
  notApplicable: number;
  failed: number;
  errored: number;
  withGaps: number;
  totalGaps: number;
  /** How many scanned tokens had at least one gap, as a ratio. */
  gapRate: number;
  byCapability: Record<string, number>;
}

/**
 * Reduce the per-token rows to a summary. Pure, so it is tested offline.
 */
export function summarise(rows: TokenCensus[]): CensusSummary {
  const scanned = rows.filter((r) => r.gapScan === 'ran');
  const withGaps = scanned.filter((r) => r.gapCount > 0);

  const byCapability: Record<string, number> = {};
  for (const row of rows) {
    for (const capability of row.capabilities) {
      byCapability[capability] = (byCapability[capability] ?? 0) + 1;
    }
  }

  return {
    tokens: rows.length,
    scanned: scanned.length,
    notApplicable: rows.filter((r) => r.gapScan === 'not-applicable').length,
    failed: rows.filter((r) => r.gapScan === 'failed').length,
    errored: rows.filter((r) => r.gapScan === 'error').length,
    withGaps: withGaps.length,
    totalGaps: rows.reduce((n, r) => n + r.gapCount, 0),
    // Of tokens actually scanned: an unreadable token is not a clean one.
    gapRate: scanned.length === 0 ? 0 : withGaps.length / scanned.length,
    byCapability,
  };
}

async function censusOne(entry: {
  id: string;
  chain: 'ethereum' | 'solana';
  address: string;
  symbol: string;
}): Promise<TokenCensus> {
  try {
    const score = await analyse(entry.chain, entry.address);
    return {
      id: entry.id,
      chain: entry.chain,
      symbol: entry.symbol,
      gapScan: score.gapScan,
      gapCount: score.dictionaryGaps.length,
      capabilities: [...new Set(score.dictionaryGaps.map((g) => g.capability ?? ('unclassified' as const)))],
      signatures: score.dictionaryGaps.map((g) => g.signature),
    };
  } catch (err) {
    // One unreachable token must not cost us the rest. Recorded as
    // `error` rather than folded into `failed`, which means something narrower:
    // we read the token but could not read its bytecode.
    return {
      id: entry.id,
      chain: entry.chain,
      symbol: entry.symbol,
      gapScan: 'error',
      gapCount: 0,
      capabilities: [],
      signatures: [],
      error: (err as Error).message,
    };
  }
}

function render(rows: TokenCensus[], summary: CensusSummary): void {
  console.log(`\n${BOLD}DICTIONARY GAP CENSUS${RESET} ${DIM}(registry seed set)${RESET}\n`);

  for (const row of rows) {
    const label = `${row.symbol} ${DIM}${row.chain}${RESET}`.padEnd(28);

    if (row.gapScan === 'error') {
      console.log(`  ${RED}!${RESET} ${label} ${RED}could not read${RESET} ${DIM}${row.error}${RESET}`);
      continue;
    }
    if (row.gapScan === 'failed') {
      console.log(`  ${RED}!${RESET} ${label} ${RED}surface unreadable, not scanned${RESET}`);
      continue;
    }
    if (row.gapScan === 'not-applicable') {
      console.log(`  ${DIM}-${RESET} ${label} ${DIM}nothing on this chain to scan${RESET}`);
      continue;
    }
    if (row.gapCount === 0) {
      console.log(`  ${GREEN}o${RESET} ${label} ${GREEN}scanned, no gaps${RESET}`);
      continue;
    }

    console.log(
      `  ${YELLOW}?${RESET} ${label} ${YELLOW}${row.gapCount} gap${row.gapCount === 1 ? '' : 's'}${RESET} ` +
        `${DIM}${row.capabilities.join(', ')}${RESET}`
    );
    for (const signature of row.signatures) console.log(`      ${DIM}${signature}${RESET}`);
  }

  console.log(`\n${BOLD}SUMMARY${RESET}`);
  console.log(`  tokens           ${summary.tokens}`);
  console.log(`  scanned          ${summary.scanned}`);
  console.log(`  not applicable   ${summary.notApplicable} ${DIM}(no surface to read)${RESET}`);
  console.log(`  unreadable       ${summary.failed + summary.errored}`);
  console.log(
    `  with gaps        ${summary.withGaps} of ${summary.scanned} scanned ` +
      `${DIM}(${Math.round(summary.gapRate * 100)}%)${RESET}`
  );
  console.log(`  gaps in total    ${summary.totalGaps}`);

  const byCapability = Object.entries(summary.byCapability).sort((a, b) => b[1] - a[1]);
  if (byCapability.length > 0) {
    console.log(`\n${BOLD}BY CAPABILITY${RESET}`);
    for (const [capability, n] of byCapability) {
      console.log(`  ${capability.padEnd(22)} ${n}`);
    }
  }

  console.log('');
}

async function main(): Promise<void> {
  const asJson = process.argv.includes('--json');
  const registry = await loadRegistry();

  const rows: TokenCensus[] = [];
  for (const entry of registry) {
    rows.push(await censusOne(entry));
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }

  const summary = summarise(rows);

  if (asJson) {
    console.log(JSON.stringify({ summary, tokens: rows }, null, 2));
    return;
  }

  render(rows, summary);

  if (summary.errored + summary.failed > 0) {
    console.log(
      `${YELLOW}note${RESET} ${summary.errored + summary.failed} token(s) could not be read. ` +
        `The census is incomplete, not failed.\n`
    );
  }
}

runIfEntry(import.meta.url, main, 'census could not run');
