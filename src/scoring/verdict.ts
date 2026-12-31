/**
 * The verdict: one level, and every reason for it.
 *
 * PURE, like the rest of this folder. METHODOLOGY.md §2 is the prose version
 * and benchmark/ is where the thresholds are measured.
 *
 * Two rules decide everything here:
 *
 *  1. The worst finding wins. Good news never cancels bad news, because every
 *     rug pull in the benchmark had plenty of good news.
 *  2. `low` has to be earned. If a check that could have found the danger was
 *     not made, the answer is `unknown`, whatever the other checks say.
 */

import type { DictionaryGap, GapScanStatus, MarketFacts, Signal, Verdict, VerdictReason, Chain } from '../types.js';

/** Every threshold the verdict uses. Round numbers on purpose: 38 coins cannot support finer ones. */
export const LIMITS = {
  /** Below both, a pool is new and small. */
  newPoolDays: 30,
  smallPoolUsd: 500_000,
  /** A coin younger than this has no track record, whatever else is true. */
  youngPoolDays: 180,
  /** Below this there is nothing to sell into. */
  deadPoolUsd: 10_000,
  thinPoolUsd: 100_000,
  highLossPct: 30,
  notableLossPct: 5,
  spikePct: 100,
  crashPct: -50,
  securedPct: 80,
  highConcentrationPct: 80,
  notableConcentrationPct: 50,
} as const;

const POWER: Partial<Record<Signal['capability'], string>> = {
  'mint-authority': 'Someone can create new tokens, which dilutes yours.',
  'freeze-authority': 'Someone can freeze a holder and stop them selling.',
  'admin-authority': 'An owner still controls the contract.',
  'upgradeability': 'The code can be replaced with different code.',
  'transfer-restriction': 'Transfers can be stopped or restricted.',
  'fee-control': 'A fee on trades can be charged or changed.',
};

export interface VerdictInput {
  chain: Chain;
  signals: Pick<Signal, 'capability' | 'state'>[];
  dictionaryGaps: Pick<DictionaryGap, 'signature' | 'capability'>[];
  gapScan: GapScanStatus;
  market: MarketFacts;
}

const usd = (n: number): string =>
  n >= 999_500 ? `$${(n / 1e6).toFixed(1)} million` : n >= 1000 ? `$${Math.round(n / 1000)},000` : `$${Math.round(n)}`;
const days = (n: number): string =>
  n < 1 ? 'less than a day' : n < 60 ? `${Math.round(n)} day${Math.round(n) === 1 ? '' : 's'}` : n < 730 ? `${Math.round(n / 30.4)} months` : `${Math.floor(n / 365)} years`;

/** The age is that of the oldest pool we could value, so it can be too short. The wording says so. */
const since = (n: number): string => (n < 1 ? days(n) : `only ${days(n)}`);

export function verdict({ chain, signals, dictionaryGaps, gapScan, market: m }: VerdictInput): Verdict {
  const reasons: VerdictReason[] = [];
  /** A check that could have found the danger was not made. */
  let blind = false;
  const add = (level: VerdictReason['level'], text: string): void => void reasons.push({ level, text });
  const missing = (text: string): void => {
    blind = true;
    add('unknown', text);
  };

  // The money behind it: our own reading, or DexScreener's figure for a pool we
  // cannot read. Saying "empty" about a token whose money is in the other one
  // would be a false statement, so the larger of the two is the one judged.
  const ours = m.poolFound === false ? 0 : m.poolFound ? m.liquidityUsd : null;
  const theirs = m.largestUnreadPoolUsd ?? 0;
  const isNew = m.poolAgeDays !== null && m.poolAgeDays < LIMITS.newPoolDays;
  const young = m.poolAgeDays !== null && m.poolAgeDays < LIMITS.youngPoolDays;
  const mainPoolUnread = ours !== null && theirs > ours;
  const money = ours === null ? null : Math.max(ours, theirs);
  const by = mainPoolUnread ? ' by a price site\u2019s figure' : '';
  /** The list of pools did not answer, so the one we read may be a side pool. */
  const othersUnchecked = chain === 'ethereum' && m.block === null && m.largestUnreadPoolUsd == null;
  // Ours are nearly empty. Is there a larger pool that we could not value? Asked only
  // then, and not of a new token: anyone can list a pool against a coin they made up,
  // and a token that cannot be sold must not get out of "high" that way.
  const nearlyEmpty = money !== null && money < LIMITS.deadPoolUsd;
  const provenNew = (m.poolAgeDays ?? m.firstListedDays ?? Infinity) < LIMITS.newPoolDays;
  const biggerExists = nearlyEmpty && m.unvaluedPool === true && !provenNew;
  const biggerPossible = nearlyEmpty && m.unvaluedPool === null && m.poolAgeDays !== null && !young;
  const mayBeSidePool = (othersUnchecked && !provenNew) || biggerExists || biggerPossible;

  // Can you get out?
  if (mayBeSidePool && (m.sellWorks === false || (m.roundTripLossPct ?? 0) >= LIMITS.highLossPct)) {
    // A side pool can fail for reasons of its own, and stETH's does. Still a fact to state.
    const what = m.sellWorks === false ? 'A test sale failed' : `Buying and selling straight back lost ${Math.round(m.roundTripLossPct!)}% of the money`;
    missing(`${what} in the largest pool we could test. There may be a larger one that we could not check.`);
  } else if (m.sellWorks === false) {
    add('high', 'A test sale failed after a test purchase worked. You may not be able to sell.');
  } else if (m.roundTripLossPct !== null && m.roundTripLossPct >= LIMITS.highLossPct) {
    add('high', `Buying and selling straight back loses ${Math.round(m.roundTripLossPct)}% of your money.`);
  } else if (m.roundTripLossPct !== null && m.roundTripLossPct >= LIMITS.notableLossPct) {
    add('caution', `Buying and selling straight back loses ${Math.round(m.roundTripLossPct)}% of your money.`);
  } else if (m.sellWorks) {
    add('ok', 'A test purchase and sale both went through at normal cost.');
  } else if (chain === 'ethereum' && m.poolFound && !mainPoolUnread) {
    missing(m.buyWorks === false ? 'A test purchase failed, so we could not test a sale.' : 'We could not test whether you can sell.');
  }

  // Is there anything to sell into?
  const mainPool = othersUnchecked ? 'The largest pool we can read' : m.unvaluedPool ? 'The largest pool we could value' : 'Its main pool';
  let judgedNew = false;
  if (money === null) {
    missing('We could not tell how much money backs this token.');
  } else if (money === 0 && m.poolFound === false) {
    missing('We found no pool we can read, so we could not check trading.');
  } else if (money < LIMITS.deadPoolUsd && othersUnchecked) {
    missing(`The pools we can read hold only ${usd(money)}, and we could not check whether there are others.`);
  } else if (biggerExists) {
    missing(`The pools we could value hold only ${usd(money)}, but a price site lists a larger one that we could not value.`);
  } else if (biggerPossible) {
    missing(`The pools we could value hold only ${usd(money)}, and we could not check whether there is a larger one.`);
  } else if (money < LIMITS.deadPoolUsd) {
    add('high', money < 1 ? 'We found no money in any pool we could value, so there may be nothing to sell into.' : `The largest pool we could value holds only ${usd(money)}${by}, so there may be almost nothing to sell into.`);
  } else if (isNew && money < LIMITS.smallPoolUsd) {
    judgedNew = true;
    add('high', `We can trace its trading back ${since(m.poolAgeDays!)}, and ${mainPool[0]!.toLowerCase()}${mainPool.slice(1)} holds ${usd(money)}${by}. Most new, small pools turn out to be scams.`);
  } else if (mainPoolUnread) {
    missing(`${mainPool} holds ${usd(money)}${by}, and we cannot read or test that pool.`);
  } else if (money < LIMITS.thinPoolUsd) {
    add('caution', `${mainPool} holds only ${usd(money)}. A modest sale would move the price.`);
  } else {
    add('ok', `${mainPool} holds ${usd(money)}.`);
  }
  if (othersUnchecked && money !== null && money >= LIMITS.deadPoolUsd) {
    missing('We could not check whether it has a larger pool somewhere else.');
  }
  if (m.poolHasHook && !mainPoolUnread) add('caution', `${mainPool} runs extra code that can change fees or stop trades. We do not read that code.`);

  // How long has it traded?
  if (m.poolAgeDays === null) {
    if (money !== 0) missing('We could not read how long it has traded.');
  } else if (!young) {
    add('ok', `It has traded for at least ${days(m.poolAgeDays)}.`);
  } else if (!judgedNew) {
    add('caution', `We can trace its trading back ${since(m.poolAgeDays)}. That is too short for a track record.`);
  }

  if (m.supplyInPoolPct !== null && m.supplyInPoolPct > 101) {
    add('high', 'Its pool holds more tokens than the total supply it reports. Hidden tokens were created.');
  }
  if (chain === 'ethereum' && m.poolFound && m.supplyInPoolPct === null) {
    missing('We could not check for hidden supply.');
  }
  if (young && m.liquiditySecuredPct !== null && m.liquiditySecuredPct < LIMITS.securedPct) {
    add('caution', `Only ${Math.round(m.liquiditySecuredPct)}% of the pool is burned or in a locker we know. Whoever holds the rest can take the money out.`);
  }

  // Who holds it?
  if (m.topHoldersPct === null) {
    add('unknown', chain === 'ethereum' ? 'Not checked: how much the biggest holders own.' : 'We could not read how concentrated the holders are.');
  } else if (m.topHoldersPct >= LIMITS.highConcentrationPct) {
    add('high', `Ten holders own ${Math.round(m.topHoldersPct)}% of the supply. They can crash the price by selling.`);
  } else if (m.topHoldersPct >= LIMITS.notableConcentrationPct) {
    add('caution', `Ten holders own ${Math.round(m.topHoldersPct)}% of the supply. They can crash the price by selling.`);
  } else {
    add('ok', `Its ten largest holders own ${Math.round(m.topHoldersPct)}% of the supply.`);
  }

  // Is it hype right now?
  if (m.priceChange7dPct !== null && m.priceChange7dPct >= LIMITS.spikePct) {
    add('caution', `Its price rose ${m.priceChange7dPct}% in a week. Spikes like that often reverse.`);
  } else if (m.priceChange7dPct !== null && m.priceChange7dPct <= LIMITS.crashPct) {
    add('caution', `Its price fell ${-m.priceChange7dPct}% in a week.`);
  }

  if (chain === 'ethereum' && m.priceChange7dPct === null && (m.poolAgeDays ?? 0) >= 8) {
    add('unknown', 'Not checked: whether its price jumped in the last week.');
  }

  // What does the code allow?
  for (const signal of signals) {
    const text = POWER[signal.capability];
    if (signal.state === 'PRESENT' && text) add('caution', text);
  }
  const unread = signals.filter((s) => s.state === 'UNKNOWN' && POWER[s.capability]).length;
  if (unread > 0) missing(`We could not read ${unread} of the ${Object.keys(POWER).length} powers someone could hold over this token.`);
  if (dictionaryGaps.length > 0) {
    const names = dictionaryGaps.slice(0, 3).map((g) => g.signature.replace(/\(.*/, '')).join(', ');
    add('caution', `It has control functions we cannot fully read: ${names}${dictionaryGaps.length > 3 ? ` and ${dictionaryGaps.length - 3} more` : ''}.`);
  }
  if (gapScan !== 'ran') missing('We could not scan all of the contract code.');
  if (unread === 0 && dictionaryGaps.length === 0 && gapScan === 'ran' && !m.poolHasHook && !signals.some((s) => s.state === 'PRESENT' && POWER[s.capability])) {
    add('ok', 'We found nobody who can create, freeze, block or tax it, beyond what is expected for this token.');
  }

  const has = (level: VerdictReason['level']): boolean => reasons.some((r) => r.level === level);
  const level = has('high') ? 'high' : blind ? 'unknown' : has('caution') ? 'caution' : 'low';

  // Whatever decided the level comes first; order within a level is as found.
  // A gap that decided nothing goes last: it is about us, not about this token.
  const order =
    level === 'unknown' ? ['unknown', 'caution', 'ok'] : blind ? ['high', 'caution', 'unknown', 'ok'] : ['high', 'caution', 'ok', 'unknown'];
  return { level, reasons: reasons.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level)) };
}
