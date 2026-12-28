'use client';

import { useRef, useState } from 'react';
import type { Chain, Score } from '@safegate/types.js';
import { addressProblem } from '@safegate/address.js';
import { ScoreResult } from '@/components/ScoreResult';

const EXAMPLES = [
  { label: 'PEPE', address: '0x6982508145454Ce325dDbE47a25d4ec3d2311933' },
  { label: 'USDC', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  { label: 'Aave', address: '0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9' },
  { label: 'LIBRA', address: 'Bo9jh3wsmcC2AjakLWzNmKJ3SgtZmXEcSaW7L2FAvUsU' },
];

/** The two address formats cannot be confused, so nobody has to pick a chain. */
const chainOf = (address: string): Chain => (address.startsWith('0x') ? 'ethereum' : 'solana');

type View =
  | { kind: 'idle' }
  | { kind: 'loading'; address: string }
  | { kind: 'error'; title: string; message: string; retry: string | null }
  | { kind: 'done'; score: Score };

export default function LookupPage() {
  const [address, setAddress] = useState('');
  const [view, setView] = useState<View>({ kind: 'idle' });
  const latest = useRef(0);

  async function lookup(raw: string) {
    const wanted = raw.trim();
    if (!wanted) return;
    if (addressProblem(chainOf(wanted), wanted)) {
      // Replaces the last report: an error above another token's verdict could
      // be read as being about this one.
      latest.current += 1;
      setView({
        kind: 'error',
        title: 'That is not a token address',
        message: 'Ethereum addresses are 0x and 40 characters. Solana ones are 32 to 44 letters and numbers.',
        retry: null,
      });
      return;
    }
    setView({ kind: 'loading', address: wanted });
    // A slow answer to an earlier lookup must not replace a later one.
    const mine = ++latest.current;
    const show = (next: View) => mine === latest.current && setView(next);

    try {
      const response = await fetch(`/api/score?chain=${chainOf(wanted)}&address=${encodeURIComponent(wanted)}`);
      // A timeout is answered by the host, not by us, and is not JSON.
      const body = await response.json().catch(() => null);
      if (response.ok && body) show({ kind: 'done', score: body as Score });
      else {
        show({
          kind: 'error',
          title: 'No report for this address',
          message: body?.error ?? 'The lookup took too long and was stopped.',
          retry: response.status === 404 ? null : wanted,
        });
      }
    } catch {
      show({ kind: 'error', title: 'We could not reach the server', message: 'Check your connection.', retry: wanted });
    }
  }

  const loading = view.kind === 'loading';

  return (
    <>
      {view.kind === 'idle' && (
        <div className="intro">
          <h1>Check a token before you buy</h1>
          <p>
            Paste its address. We test whether you can sell it, how much money backs it, and what its owners can do to
            you.
          </p>
        </div>
      )}

      <form
        className="lookup"
        onSubmit={(e) => {
          e.preventDefault();
          void lookup(address);
        }}
      >
        <input
          className="input"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Token address"
          aria-label="Token address, Ethereum or Solana"
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn" type="submit" disabled={loading}>
          Check
        </button>
      </form>
      {view.kind === 'idle' && (
        <p className="examples">
          Or try
          {EXAMPLES.map((ex) => (
            <button
              key={ex.address}
              type="button"
              className="link-button"
              onClick={() => {
                setAddress(ex.address);
                void lookup(ex.address);
              }}
            >
              {ex.label}
            </button>
          ))}
        </p>
      )}

      <div aria-live="polite" aria-busy={loading}>
        {loading && (
          <div className="report">
            <p className="token">
              <small>Reading the chain. This takes a few seconds.</small>
            </p>
            <div className="skeleton" style={{ height: '17rem', marginTop: '0.75rem' }} />
          </div>
        )}

        {view.kind === 'error' && (
          <div className="notice" role="alert">
            <h2>{view.title}</h2>
            <p>{view.message}</p>
            {view.retry !== null && (
              <button type="button" className="link-button" onClick={() => view.retry && void lookup(view.retry)}>
                Try again
              </button>
            )}
          </div>
        )}

        {view.kind === 'done' && <ScoreResult key={view.score.computedAt} score={view.score} />}
      </div>
    </>
  );
}
