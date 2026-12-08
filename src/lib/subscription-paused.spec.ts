import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import {
  clearSymbols,
  ClientError,
  downloadAudioFile,
  getCompany,
  getSP500Companies,
  getTranscript,
  InsufficientApiAccessError,
  setApiKey,
  SubscriptionPausedError,
} from '../index';

// What the API answers for a key whose subscription is paused.
const PAUSED_SENTENCE =
  'Your subscription is paused. Resume it at https://earningscall.biz/subscriptions to restore API access.';
const PAUSED_BODY = {
  error: PAUSED_SENTENCE,
  code: 'subscription_paused',
  documentation_url: 'https://earningscall.biz/docs/errors#subscription_paused',
  request_id: 'req-0123456789',
};
const KEY_STAYS =
  ' Your API key stays the same, so your code works again as soon as you resume.';

function pausedResponse(
  options: { header?: boolean; body?: string | null } = {},
): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (options.header !== false) {
    headers['x-error-code'] = 'subscription_paused';
  }
  const body =
    options.body === undefined ? JSON.stringify(PAUSED_BODY) : options.body;
  return new Response(body, { status: 403, headers });
}

const symbolsText =
  '1\tABC\tABC Test Company Inc.\t9\t30\n1\tDEF\tDEF Test Company Inc.\t9\t122';

/** Answers each request by its path; a fresh Response every time, as fetch does. */
function mockFetchByPath(routes: Record<string, () => Response>) {
  global.fetch = jest.fn((input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const route = routes[url.pathname];
    if (!route) {
      return Promise.reject(new Error(`Unhandled request: ${url}`));
    }
    return Promise.resolve(route());
  }) as typeof fetch;
}

const symbolsOk = () => new Response(symbolsText, { status: 200 });

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the promise to reject');
}

describe('paused subscription', () => {
  beforeEach(() => {
    setApiKey(undefined);
    clearSymbols();
  });

  test('the first call tells a paused customer how to resume', async () => {
    // getCompany() is usually the first call a program makes; it loads the symbol list.
    mockFetchByPath({ '/symbols-v2.txt': () => pausedResponse() });
    const error = await caught(getCompany({ symbol: 'ABC' }));
    expect(error).toBeInstanceOf(SubscriptionPausedError);
    const paused = error as SubscriptionPausedError;
    expect(paused.name).toBe('SubscriptionPausedError');
    expect(paused.message).toBe(PAUSED_SENTENCE + KEY_STAYS);
    expect(paused.resumeUrl).toBe('https://earningscall.biz/subscriptions');
    expect(paused.documentationUrl).toBe(
      'https://earningscall.biz/docs/errors#subscription_paused',
    );
    expect(paused.requestId).toBe('req-0123456789');
    expect(paused.response.status).toBe(403);
    // The body was read from a clone, so it is still there for the caller.
    expect(await paused.response.json()).toEqual(PAUSED_BODY);
  });

  test.each([
    ['basic transcript', 1],
    ['speaker groups', 2],
    ['word level timestamps', 3],
    ['questions and answers', 4],
  ])(
    '%s raises SubscriptionPausedError, not "upgrade your plan"',
    async (_name, level) => {
      mockFetchByPath({
        '/symbols-v2.txt': symbolsOk,
        '/transcript': () => pausedResponse(),
      });
      const company = await getCompany({ symbol: 'ABC' });
      const options = { year: 2022, quarter: 1 };
      const call = [
        () => company.getBasicTranscript(options),
        () => company.getSpeakerGroups(options),
        () => company.getWordLevelTimestamps(options),
        () => company.getQuestionAndAnswerTranscript(options),
      ][level - 1];
      const error = await caught(call());
      expect(error).toBeInstanceOf(SubscriptionPausedError);
      expect((error as Error).message).not.toContain('Upgrade');
    },
  );

  test('events raise SubscriptionPausedError', async () => {
    mockFetchByPath({
      '/symbols-v2.txt': symbolsOk,
      '/events': () => pausedResponse(),
    });
    const company = await getCompany({ symbol: 'ABC' });
    await expect(company.events()).rejects.toBeInstanceOf(
      SubscriptionPausedError,
    );
  });

  test('S&P 500 companies raise SubscriptionPausedError', async () => {
    mockFetchByPath({ '/symbols/sp500.txt': () => pausedResponse() });
    await expect(getSP500Companies()).rejects.toBeInstanceOf(
      SubscriptionPausedError,
    );
  });

  test('a paused audio download raises and writes no file', async () => {
    mockFetchByPath({ '/audio': () => pausedResponse() });
    const outputFilePath = path.join(
      os.tmpdir(),
      `earningscall-paused-${process.pid}.mp3`,
    );
    await expect(
      downloadAudioFile('NASDAQ', 'ABC', 2022, 1, outputFilePath),
    ).rejects.toBeInstanceOf(SubscriptionPausedError);
    expect(fs.existsSync(outputFilePath)).toBe(false);
  });

  test('recognized by the body code without the header', async () => {
    mockFetchByPath({ '/transcript': () => pausedResponse({ header: false }) });
    const error = await caught(getTranscript('NASDAQ', 'ABC', 2022, 1, 1));
    expect(error).toBeInstanceOf(SubscriptionPausedError);
    expect((error as Error).message).toBe(PAUSED_SENTENCE + KEY_STAYS);
  });

  test('recognized by the header without a body', async () => {
    mockFetchByPath({ '/transcript': () => pausedResponse({ body: null }) });
    const error = await caught(getTranscript('NASDAQ', 'ABC', 2022, 1, 1));
    expect(error).toBeInstanceOf(SubscriptionPausedError);
    const paused = error as SubscriptionPausedError;
    expect(paused.message).toBe(
      'Your subscription is paused. Resume it at https://earningscall.biz/subscriptions to restore API access.' +
        KEY_STAYS,
    );
    expect(paused.resumeUrl).toBe('https://earningscall.biz/subscriptions');
    expect(paused.documentationUrl).toBeUndefined();
    expect(paused.requestId).toBeUndefined();
  });

  test('a plan restriction 403 is still InsufficientApiAccessError', async () => {
    mockFetchByPath({
      '/symbols-v2.txt': symbolsOk,
      '/transcript': () =>
        new Response(
          JSON.stringify({
            error: 'Your plan does not include this data.',
            code: 'plan_restriction',
          }),
          { status: 403, headers: { 'x-plan-name': 'basic' } },
        ),
    });
    const company = await getCompany({ symbol: 'ABC' });
    await expect(
      company.getSpeakerGroups({ year: 2022, quarter: 1 }),
    ).rejects.toThrow(
      'Your plan (basic) does not include Enhanced Transcript Data.',
    );
  });

  test('is not swallowed by handlers for InsufficientApiAccessError', () => {
    // Code that skips what its plan doesn't cover must not hide a pause: every
    // request is refused, and the way back is to resume.
    const error = new SubscriptionPausedError('paused', pausedResponse(), {
      resumeUrl: 'https://earningscall.biz/subscriptions',
    });
    expect(error).toBeInstanceOf(ClientError);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(InsufficientApiAccessError);
  });
});
