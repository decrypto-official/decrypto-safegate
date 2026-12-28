'use client';

import { AXES, VERDICT_WORDS, type Capability, type Score, type SignalState, type VerdictLevel } from '@safegate/types.js';
import { CopyAddress } from './CopyAddress';
import { Mark } from './Mark';

/**
 * The report: the verdict, why, then everything behind it.
 *
 * The verdict never appears without its reasons, and the reasons it rests on
 * are never folded away. What is folded is the working: each power's reading,
 * the limits and the provenance.
 */

export const SUMMARY: Record<VerdictLevel, string> = {
  high: 'We found at least one serious warning sign.',
  caution: 'Nothing here proves a scam, but look at this first.',
  low: 'The checks we rely on found no serious problem. That does not make it safe.',
  unknown: 'We could not make every check, so we will not guess.',
};

const POWER: Record<Capability, string> = {
  'mint-authority': 'Create new tokens',
  'freeze-authority': 'Freeze a holder',
  'admin-authority': 'Control the contract',
  'upgradeability': 'Replace the code',
  'transfer-restriction': 'Stop or seize transfers',
  'fee-control': 'Charge a fee on trades',
  'metadata-mutability': 'Change the name or displayed balance',
};

const ANSWER: Record<SignalState, string> = {
  PRESENT: 'Yes',
  EXPECTED: 'Yes, expected',
  ABSENT: 'No',
  UNKNOWN: 'Not known',
};

const STATE_ORDER: Record<SignalState, number> = { PRESENT: 0, UNKNOWN: 1, EXPECTED: 2, ABSENT: 3 };

export function ScoreResult({ score }: { score: Score }) {
  const signals = AXES.flatMap((axis) => score.axes[axis].signals).sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
  const { verdict } = score;

  return (
    <article className="report">
      <h1 className="token">
        {/* One line each. The token's author wrote these, and they sit above our verdict. */}
        <span>{score.symbol ?? 'Unnamed token'}</span>
        {score.name && score.name !== score.symbol && <small>{score.name}</small>}
        <CopyAddress chain={score.chain} address={score.address} />
      </h1>

      {verdict && (
        <div className={`verdict verdict-${verdict.level}`}>
          <h2>{VERDICT_WORDS[verdict.level]}</h2>
          <p>{SUMMARY[verdict.level]}</p>
          <ul className="reasons">
            {verdict.reasons.map((reason) => (
              <li key={reason.text}>
                <Mark level={reason.level} />
                <span>{reason.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <section>
        <h3>What someone could do to it</h3>
        <p>Seven powers, read from the token&apos;s own code. Open one to see how we know.</p>
        <div className="rows">
          {signals.map((signal) => {
            const hit = signal.observations.find((o) => o.value !== null && o.value !== undefined);
            return (
              <details key={signal.capability}>
                <summary>
                  <span>{POWER[signal.capability]}</span>
                  <span>
                    <span className={`state state-${signal.state}`}>{ANSWER[signal.state]}</span>
                  </span>
                </summary>
                <div className="body">
                  <p>{signal.reasoning}</p>
                  <p className="source">
                    {signal.capability}: {signal.state}, counts towards {signal.axis}
                    {hit?.patternId ? `, read by ${hit.patternId}` : ''}
                  </p>
                </div>
              </details>
            );
          })}
        </div>
      </section>

      {score.dictionaryGaps.length > 0 && (
        <section>
          <h3>Functions we could not read</h3>
          <p>
            {score.dictionaryGaps.every((g) => g.surface === 'solana-extension')
              ? 'These are switched on, and we cannot tell who holds them. They are in no score below.'
              : 'The contract has these, and we cannot tell who may use them. They are in no score below.'}
          </p>
          <div className="rows">
            {score.dictionaryGaps.map((gap) => (
              <details key={gap.selector}>
                <summary>
                  <span className="mono">{gap.signature}</span>
                  <span>{gap.capability ?? 'not classified'}</span>
                </summary>
                <div className="body">
                  <p>{gap.note}</p>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      {score.disagreements.length > 0 && (
        <section>
          <h3>Sources disagree</h3>
          <div className="rows">
            {score.disagreements.map((d) => (
              <details key={d.capability + d.theirs.source} open>
                <summary>
                  <span>{d.capability}</span>
                  <span>{d.theirs.source}</span>
                </summary>
                <div className="body">
                  <p>
                    Ours: {JSON.stringify(d.ours.value)}. Theirs: {JSON.stringify(d.theirs.value)}.
                  </p>
                  <p>{d.note}</p>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3>Scores</h3>
        <p>
          How much those powers weigh, from 0 to 100. Higher is worse. {score.coverage.scored} of{' '}
          {score.coverage.applicable} checks resolved.
        </p>
        <dl className="scores">
          {AXES.map((axis) => {
            const a = score.axes[axis];
            return (
              <div key={axis}>
                <dt>{axis}</dt>
                {/* Nothing resolved is not a zero. A zero here would be the best
                    score on the page, earned by checking nothing. */}
                <dd>
                  {a.assessed ? a.value : 'n/a'}
                  <small>
                    {a.assessed ? `${a.coverage.scored} of ${a.coverage.applicable} checks` : 'nothing resolved'}
                  </small>
                </dd>
              </div>
            );
          })}
        </dl>
      </section>

      <section>
        <h3>About this report</h3>
        <div className="rows">
          <details>
            <summary>
              <span>What it cannot tell you</span>
              <span>{score.limitations.length} limits</span>
            </summary>
            <div className="body">
              <ul>
                {score.limitations.map((limitation) => (
                  <li key={limitation}>{limitation}</li>
                ))}
                <li>
                  {typeof score.incident === 'string'
                    ? 'Past incidents: insufficient data. We do not read transaction history, so this is an absent record and not a clean one.'
                    : `Past incidents: ${score.incident.flags.join(', ')}.`}
                </li>
              </ul>
            </div>
          </details>

          {score.unverified.map((u) => (
            <details key={u.label}>
              <summary>
                <span>{u.label}</span>
                <span>from {u.source}, unconfirmed</span>
              </summary>
              <div className="body">
                <p>{u.value === null || u.value === undefined ? 'Unknown.' : `${String(u.value)}.`}</p>
                <p>{u.caveat}</p>
              </div>
            </details>
          ))}

          <details>
            <summary>
              <span>Registry entry</span>
              <span>{score.registryEntry ? score.registryEntry.archetype : 'none'}</span>
            </summary>
            <div className="body">
              <p>
                {score.registryEntry
                  ? `Verified ${score.registryEntry.verifiedAt} by ${score.registryEntry.approvedBy}. An entry records which powers are expected and why. It never means a token is safe.`
                  : 'Nobody has recorded which powers are expected for this token. That is true of most honest tokens.'}
              </p>
            </div>
          </details>

          <details>
            <summary>
              <span>Check it yourself</span>
              <span>method {score.methodologyVersion}</span>
            </summary>
            <div className="body">
              <p>
                Read {score.computedAt}
                {score.market && score.market.sources.length > 0 ? `. Trading facts from ${score.market.sources.join(' and ')}` : ''}.
              </p>
              <p className="mono source">{score.inputSnapshotHash}</p>
              <p>
                <a href={`/api/score?chain=${score.chain}&address=${score.address}`}>Get this report as data</a>. The
                command <span className="mono">safegate verify</span> recomputes it from that file alone.
              </p>
            </div>
          </details>
        </div>
      </section>
    </article>
  );
}
