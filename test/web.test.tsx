/**
 * The main user flow, offline: the endpoint the lookup box calls, and what the
 * page renders from its answer. Only the chain is stubbed; the dictionary, the
 * registry and the scorer are the real ones.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from '../apps/web/node_modules/react-dom/server.node.js';
import { GET } from '../apps/web/app/api/score/route.js';
import { ScoreResult } from '../apps/web/components/ScoreResult.js';
import { parseScore } from '../src/scoring/schema.js';
import { VERDICT_WORDS, type Score } from '../src/types.js';

const TOKEN = '0x' + 'ab'.repeat(20);
const OWNER = '0x' + '11'.repeat(20);
const ZERO_WORD = '0x' + '0'.repeat(64);
const word = (address: string) => '0x' + address.slice(2).padStart(64, '0');

/** Runtime bytecode that dispatches symbol() and nothing else. */
const PLAIN_CODE = '0x6395d89b41';

type Answer = { result?: unknown; error?: { code: number; message: string } } | 'down';

function stubChain(answer: (method: string, params: unknown[]) => Answer) {
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const { method, params } = JSON.parse(init.body);
    const reply = answer(method, params);
    if (reply === 'down') return new Response('slow down', { status: 429 });
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, ...reply }), { status: 200 });
  });
}

const REVERT = { error: { code: 3, message: 'execution reverted' } };

/** An ERC-20 with a live owner() and nothing else the dictionary reads. */
function ownedToken(method: string, params: unknown[]): Answer {
  if (method === 'eth_getCode') return { result: PLAIN_CODE };
  if (method === 'eth_getStorageAt') return { result: ZERO_WORD };
  if (method === 'eth_call') {
    const data = (params[0] as { data: string }).data;
    if (data === '0x95d89b41') return { result: '0x' + Buffer.from('TEST').toString('hex').padEnd(64, '0') };
    if (data === '0x8da5cb5b') return { result: word(OWNER) };
  }
  return REVERT;
}

const get = (query: string) => GET(new Request(`http://test/api/score?${query}`));

afterEach(() => vi.unstubAllGlobals());

describe('GET /api/score', () => {
  it.each([
    ['chain=dogecoin&address=' + TOKEN, /chain must be/],
    ['chain=ethereum', /address is required/],
    ['chain=ethereum&address=0x123', /does not look like an Ethereum address/],
    ['chain=solana&address=' + TOKEN, /does not look like a Solana mint/],
  ])('refuses %s with 400', async (query, message) => {
    const response = await get(query);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(message);
  });

  it('returns a complete score that matches the published contract', async () => {
    stubChain(ownedToken);
    const response = await get(`chain=ethereum&address=${TOKEN}`);
    expect(response.status).toBe(200);

    const score = parseScore(await response.json());
    expect(score.symbol).toBe('TEST');
    const admin = score.axes.control.signals.find((s) => s.capability === 'admin-authority');
    expect(admin?.state).toBe('PRESENT');
    expect(score.limitations.length).toBeGreaterThan(0);
  });

  it('refuses a wallet with 404 rather than scoring it clean', async () => {
    stubChain((method) => (method === 'eth_getCode' ? { result: '0x' } : REVERT));
    const response = await get(`chain=ethereum&address=${TOKEN}`);
    expect(response.status).toBe(404);
    expect((await response.json()).reason).toBe('no-code');
  });

  it('never reports a clean capability when every endpoint is down', async () => {
    stubChain(() => 'down');
    const response = await get(`chain=ethereum&address=${TOKEN}`);
    const score = (await response.json()) as Score;
    const states = Object.values(score.axes).flatMap((a) => a.signals.map((s) => s.state));
    expect(new Set(states)).toEqual(new Set(['UNKNOWN']));
    expect(score.coverage.scored).toBe(0);
  });

  it('answers 502 when a Solana mint cannot be read at all', async () => {
    stubChain(() => 'down');
    const response = await get('chain=solana&address=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
    expect(response.status).toBe(502);
  });
});

describe('the result page', () => {
  it('shows every signal with its state and reason, the coverage and the limitations', async () => {
    stubChain(ownedToken);
    const score = (await (await get(`chain=ethereum&address=${TOKEN}`)).json()) as Score;
    const text = renderToStaticMarkup(<ScoreResult score={score} />)
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&');

    expect(text).toContain('TEST');
    expect(text).toContain(VERDICT_WORDS[score.verdict!.level]);
    for (const reason of score.verdict!.reasons) expect(text).toContain(reason.text);
    for (const axis of Object.values(score.axes)) {
      for (const signal of axis.signals) {
        expect(text).toContain(signal.reasoning);
        expect(text).toContain(signal.state);
      }
    }
    expect(text).toContain(`${score.coverage.scored} of ${score.coverage.applicable}`);
    for (const limitation of score.limitations) expect(text).toContain(limitation);
  });
});
