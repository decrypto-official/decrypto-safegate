/**
 * Score endpoint.
 *
 * Note there is no `?format=value` or `?fields=score`. The full triple of axes,
 * coverage and reasoning is the only representation available, in the API as in
 * the CLI. A caller who wants a lone number has to strip it themselves, which
 * makes that a deliberate act rather than something the API invited.
 */

import { NextResponse } from 'next/server';
import { analyse } from '@safegate/pipeline.js';
import { PatternLoadError } from '@safegate/patterns/resolve.js';
import { RegistryLoadError } from '@safegate/registry/lookup.js';
import { UnscoreableAddressError } from '@safegate/errors.js';
import { addressProblem } from '@safegate/address.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  const chain = searchParams.get('chain');
  const address = searchParams.get('address')?.trim();

  if (chain !== 'ethereum' && chain !== 'solana') {
    return NextResponse.json({ error: 'chain must be ethereum or solana' }, { status: 400 });
  }
  if (!address) {
    return NextResponse.json({ error: 'address is required' }, { status: 400 });
  }

  const problem = addressProblem(chain, address);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  try {
    const score = await analyse(chain, address);
    return NextResponse.json(score, {
      // Scores are point-in-time. An upgradeable contract can change next block,
      // so a short cache is honest and a long one is not.
      headers: { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' },
    });
  } catch (err) {
    // A wallet, an empty address or a non-mint account has nothing to score.
    // Before 0.2.0 it got a clean 0 on every axis instead of this.
    if (err instanceof UnscoreableAddressError) {
      return NextResponse.json({ error: err.message, reason: err.reason }, { status: 404 });
    }
    // A missing dictionary or registry is a deployment fault on our side. It must
    // never degrade to a 200 with an empty score, because an empty score reads as
    // a clean bill of health.
    if (err instanceof PatternLoadError || err instanceof RegistryLoadError) {
      return NextResponse.json(
        { error: `server data unavailable: ${(err as Error).message}` },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: `could not read the chain: ${(err as Error).message}` },
      { status: 502 }
    );
  }
}
