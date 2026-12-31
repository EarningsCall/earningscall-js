import fs from 'fs';
import { LIB_VERSION } from './version';
import {
  BadRequestError,
  InsufficientApiAccessError,
  InternalServerError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
  UnexpectedError,
} from './errors';
import { DownloadAudioFileResponse } from '../types';
import os from 'os';

const API_BASE =
  process.env.EARNINGSCALL_API_BASE || 'https://api.earningscall.dev';
// The API answers in its newest format unless a request names one, so name the format
// this library reads: a later format can't change what it returns.
const API_SCHEMA_VERSION = 'v4';

let _apiKey: string | undefined;

export function setApiKey(apiKey: string | undefined): void {
  _apiKey = apiKey;
}

export function getApiKey(): string {
  if (_apiKey !== undefined) {
    return _apiKey;
  }
  return (
    process.env.ECALL_API_KEY || process.env.EARNINGSCALL_API_KEY || 'demo'
  );
}

export function apiKeyParam(): { apikey: string } {
  return { apikey: getApiKey() };
}

export function isDemoAccount(): boolean {
  return getApiKey() === 'demo';
}

function getUserAgent(): string {
  const osType = os.type();
  const osRelease = os.release();
  const platform = os.platform();
  const arch = os.arch();
  const nodeVersion = process.version;
  const earningsCallVersion = LIB_VERSION;
  return `EarningsCallJavaScript/${earningsCallVersion} (${platform} ${osType}/${osRelease}; ${arch}) Node.js/${nodeVersion.slice(1)}`;
}

function getHeaders(): { [key: string]: string } {
  return {
    'User-Agent': getUserAgent(),
    'X-EarningsCall-Version': LIB_VERSION,
    'X-API-Version-Schema': API_SCHEMA_VERSION,
  };
}

export function handleErrorStatusCodes(response: Response) {
  if (response.status === 401) {
    throw new UnauthorizedError(response);
  }
  if (response.status === 404) {
    throw new NotFoundError(response);
  }
  if (response.status === 403) {
    throw new InsufficientApiAccessError(
      'Insufficient API access rights',
      response,
    );
  }
  if (response.status === 429) {
    throw new TooManyRequestsError(response);
  }
  if (response.status === 400) {
    throw new BadRequestError(response);
  }
  if (response.status === 500) {
    throw new InternalServerError(response);
  }
  if (response.status !== 200) {
    throw new UnexpectedError(
      `HTTP error status: ${response.status}`,
      response,
    );
  }
}

export async function doGet(
  path: string,
  params: Record<string, string>,
): Promise<Response> {
  const finalParams = {
    ...apiKeyParam(),
    ...params,
  };
  const url = new URL(`${API_BASE}/${path}`);
  Object.entries(finalParams).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });
  const response = await fetch(url, {
    method: 'GET',
    headers: getHeaders(),
  });
  handleErrorStatusCodes(response);
  return response;
}

export async function getEvents(
  exchange: string,
  symbol: string,
): Promise<unknown> {
  const params = {
    exchange,
    symbol,
  };
  const response = await doGet('events', params);
  return response.json();
}

type V4Transcript = {
  level?: number;
  speakers?: { speaker: { id: string; name?: string; title?: string } }[];
};

/**
 * Keeps the shape this library has always returned. v4 puts each speaker's name and title
 * inside `speaker`; here that is the speaker's id, with the names in `speaker_name_map_v2`.
 * v4 also leaves out a field with no value, which used to be null.
 */
function fromV4(transcript: V4Transcript): unknown {
  if (transcript.level === 4) {
    return { questions_and_answers: null, ...transcript };
  }
  if (!transcript.speakers) {
    return transcript;
  }
  const names: Record<string, { name: string; title: string | null }> = {};
  const speakers = transcript.speakers.map((group) => {
    const { id, name, title } = group.speaker;
    if (name) {
      names[id] = { name, title: title ?? null };
    }
    return { ...group, speaker: id };
  });
  return { ...transcript, speakers, speaker_name_map_v2: names };
}

export async function getTranscript(
  exchange: string,
  symbol: string,
  year: number,
  quarter: number,
  level: number,
): Promise<unknown> {
  const params = {
    ...apiKeyParam(),
    exchange,
    symbol,
    year: year.toString(),
    quarter: quarter.toString(),
    level: (level || 1).toString(),
  };
  const response = await doGet('transcript', params);
  return fromV4((await response.json()) as V4Transcript);
}

export async function getSymbolsV2(): Promise<Response> {
  const response = await doGet('symbols-v2.txt', {});
  return response;
}

export async function getSp500CompaniesTxtFile(): Promise<string> {
  const response = await doGet('symbols/sp500.txt', {});
  return response.text();
}

export async function downloadAudioFile(
  exchange: string,
  symbol: string,
  year: number,
  quarter: number,
  outputFilePath?: string,
): Promise<DownloadAudioFileResponse> {
  const params = {
    ...apiKeyParam(),
    exchange,
    symbol,
    year: year.toString(),
    quarter: quarter.toString(),
  };
  const localFilename =
    outputFilePath || `${exchange}_${symbol}_${year}_${quarter}.mp3`;
  const url = new URL(`${API_BASE}/audio`);
  Object.entries(params).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });
  const response = await fetch(url, {
    headers: getHeaders(),
  });
  handleErrorStatusCodes(response);
  const responseHeaders = response.headers;
  const contentLength = Number(responseHeaders.get('Content-Length'));
  const contentType = responseHeaders.get('Content-Type');
  const lastModified = new Date(responseHeaders.get('Last-Modified') || '');

  const writer = fs.createWriteStream(localFilename);
  const buffer = await response.arrayBuffer();
  const uint8Array = new Uint8Array(buffer);
  writer.write(uint8Array);

  const result: DownloadAudioFileResponse = {
    outputFilePath: localFilename,
    contentLength,
    contentType: contentType || undefined,
    lastModified,
  };

  return new Promise((resolve, reject) => {
    writer.end(() => resolve(result));
    writer.on('error', reject);
  });
}
