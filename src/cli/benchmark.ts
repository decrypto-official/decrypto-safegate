#!/usr/bin/env node
/**
 * Does the verdict get real coins right?
 *
 *   npm run benchmark               score the recorded evidence, offline
 *   npm run benchmark -- --tuning   leave the held-out coins out of the output
 *   npm run benchmark -- --capture  read all of it again from archive nodes
 *
 * benchmark/README.md says how the coins were chosen, what the split is for and
 * what the result does not show. Change a threshold in scoring/verdict.ts while
 * looking at `--tuning` only, then run the full set once.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { analyse } from '../pipeline.js';
import { verdict, type VerdictInput } from '../scoring/verdict.js';
import { AXES, type Axis, type VerdictLevel } from '../types.js';
import { RESET, DIM, BOLD, RED, YELLOW, GREEN, BLUE, runIfEntry } from './terminal.js';

export type Outcome = 'rug' | 'faded' | 'lasted';

export interface BenchmarkCoin {
  symbol: string;
  address: string;
  outcome: Outcome;
  /** Scored as it looked at this block: before the drain, or 30 days after it first traded. */
  block: number;
  /** Two days after it first traded. A stress test: how loud is the verdict about a coin that will be fine? */
  earlyBlock?: number;
  detail: string;
  source: string;
  heldOut: boolean;
}

export interface Evidence extends Omit<VerdictInput, 'chain'> {
  axes: Record<Axis, number | null>;
}

export type EvidenceFile = Record<string, { before: Evidence; early?: Evidence }>;

/**
 * What a wrong answer costs. Written down before the new logic was scored.
 * Telling someone a rug pull looks fine is the worst mistake there is.
 */
export const COST: Record<Outcome, Record<VerdictLevel, number>> = {
  rug: { high: 0, caution: 3, unknown: 3, low: 10 },
  faded: { high: 1, caution: 0, unknown: 1, low: 3 },
  lasted: { high: 4, caution: 1, unknown: 2, low: 0 },
};

/**
 * The verdict a reader took from the page before methodology 0.4.0, which had
 * no verdict: the colour of the worst axis, by the bands the page painted.
 */
export function colourOfWorstAxis(evidence: Evidence): VerdictLevel {
  const assessed = AXES.map((a) => evidence.axes[a]).filter((v): v is number => v !== null);
  if (assessed.length === 0) return 'unknown';
  const worst = Math.max(...assessed);
  return worst >= 60 ? 'high' : worst >= 30 ? 'caution' : 'low';
}

export const newVerdict = (evidence: Evidence): VerdictLevel => verdict({ chain: 'ethereum', ...evidence }).level;

export interface Tally {
  coins: number;
  cost: number;
  counts: Record<Outcome, Partial<Record<VerdictLevel, number>>>;
}

export function tally(
  coins: BenchmarkCoin[],
  evidence: EvidenceFile,
  judge: (e: Evidence) => VerdictLevel,
  at: (coin: BenchmarkCoin) => Evidence = (coin) => evidence[coin.address]!.before
): Tally {
  const out: Tally = { coins: coins.length, cost: 0, counts: { rug: {}, faded: {}, lasted: {} } };
  for (const coin of coins) {
    const level = judge(at(coin));
    out.cost += COST[coin.outcome][level];
    out.counts[coin.outcome][level] = (out.counts[coin.outcome][level] ?? 0) + 1;
  }
  return out;
}

const file = (name: string): string => fileURLToPath(new URL(`../../benchmark/${name}`, import.meta.url));

export async function loadBenchmark(): Promise<{ coins: BenchmarkCoin[]; evidence: EvidenceFile }> {
  const [coins, evidence] = await Promise.all([readFile(file('coins.json'), 'utf8'), readFile(file('evidence.json'), 'utf8')]);
  return { coins: JSON.parse(coins), evidence: JSON.parse(evidence) };
}

async function captureOne(address: string, block: number): Promise<Evidence> {
  for (let attempt = 1; ; attempt += 1) {
    const s = await analyse('ethereum', address, { block, ignoreRegistry: true });
    const signals = AXES.flatMap((a) => s.axes[a].signals);
    const market = s.market!;
    const throttled =
      signals.some((x) => x.observations.some((o) => o.read === 'unavailable')) ||
      market.poolFound === null ||
      (market.poolFound && (market.liquidityUsd === null || market.poolAgeDays === null || market.supplyInPoolPct === null));
    if (throttled && attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
      continue;
    }
    return {
      axes: Object.fromEntries(AXES.map((a) => [a, s.axes[a].assessed ? s.axes[a].value : null])) as Evidence['axes'],
      signals: signals.map(({ capability, state }) => ({ capability, state })),
      dictionaryGaps: s.dictionaryGaps.map(({ signature, capability }) => ({ signature, capability })),
      gapScan: s.gapScan,
      market,
    };
  }
}

async function capture(coins: BenchmarkCoin[]): Promise<void> {
  const evidence: EvidenceFile = {};
  for (const coin of coins) {
    evidence[coin.address] = {
      before: await captureOne(coin.address, coin.block),
      ...(coin.earlyBlock ? { early: await captureOne(coin.address, coin.earlyBlock) } : {}),
    };
    process.stderr.write('.');
  }
  await writeFile(file('evidence.json'), JSON.stringify(evidence, null, 1) + '\n');
  process.stderr.write('\n');
}

const COLOUR: Record<VerdictLevel, string> = { high: RED, caution: YELLOW, low: GREEN, unknown: BLUE };
const paint = (level: VerdictLevel): string => `${COLOUR[level]}${level.padEnd(8)}${RESET}`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--capture')) await capture((await loadBenchmark()).coins);

  const { coins, evidence } = await loadBenchmark();
  const shown = args.includes('--tuning') ? coins.filter((c) => !c.heldOut) : coins;

  console.log(`\n${BOLD}${'coin'.padEnd(12)} ${'outcome'.padEnd(8)} old      new      day 2${RESET}`);
  for (const coin of shown) {
    const { before, early } = evidence[coin.address]!;
    const first = verdict({ chain: 'ethereum', ...before }).reasons[0]!.text;
    console.log(
      `${coin.symbol.padEnd(12)} ${coin.outcome.padEnd(8)} ${paint(colourOfWorstAxis(before))} ${paint(newVerdict(before))} ` +
        `${early ? paint(newVerdict(early)) : '        '} ${coin.heldOut ? 'held out ' : ''}${DIM}${first.slice(0, 90)}${RESET}`
    );
  }

  const report = (name: string, set: BenchmarkCoin[], at?: (coin: BenchmarkCoin) => Evidence): void => {
    if (set.length === 0) return;
    const describe = (t: Tally): string =>
      `cost ${String(t.cost).padStart(3)}   ` +
      (['rug', 'faded', 'lasted'] as const)
        .map((o) => `${o}: ${Object.entries(t.counts[o]).map(([level, n]) => `${n} ${level}`).join(', ')}`)
        .join('  |  ');
    console.log(`\n${BOLD}${name}${RESET} ${DIM}(${set.length} coins, lower cost is better)${RESET}`);
    console.log(`  old  ${describe(tally(set, evidence, colourOfWorstAxis, at))}`);
    console.log(`  new  ${describe(tally(set, evidence, newVerdict, at))}`);
  };
  // Rugs die young, so `before` compares days-old rugs with month-old coins and
  // age alone could separate them. This row scores the others at two days old.
  const reportSameAge = (set: BenchmarkCoin[]): void =>
    report('Same-age stress test: rugs before, everything else on day 2', set, (coin) => evidence[coin.address]!.early ?? evidence[coin.address]!.before);

  report('Tuning set', shown.filter((c) => !c.heldOut));
  if (!args.includes('--tuning')) {
    report('Held out', coins.filter((c) => c.heldOut));
    report('Full set', coins);
    reportSameAge(coins);
  }
  console.log('');
}

runIfEntry(import.meta.url, main, 'benchmark failed');
