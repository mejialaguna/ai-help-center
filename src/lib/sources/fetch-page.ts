import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import zlib from 'node:zlib';

import { isPublicAddress } from './address';

import type { IncomingMessage } from 'node:http';
import type { LookupFunction } from 'node:net';
import type { Readable } from 'node:stream';

export type PageFetchErrorCode =
  | 'invalid_url'
  | 'blocked'
  | 'timeout'
  | 'not_html'
  | 'http_status'
  | 'too_many_redirects'
  | 'network';

export class PageFetchError extends Error {
  constructor(
    readonly code: PageFetchErrorCode,
    message: string,
    /** The HTTP status, for `http_status`. */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'PageFetchError';
  }
}

export interface FetchedPage {
  /** The URL after redirects. */
  url: string;
  kind: 'html' | 'text';
  body: string;
  /** The page was larger than `maxBytes`, so only its start was read. */
  cut: boolean;
}

export interface FetchPageOptions {
  signal?: AbortSignal;
  /** Tests point this at a local server. Production keeps the default. */
  isAllowedAddress?: (address: string) => boolean;
  /** Ports a URL may name. An empty string is the default port. */
  allowedPorts?: string[];
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

const DEFAULTS = {
  allowedPorts: ['', '80', '443'],
  timeoutMs: 10_000,
  maxBytes: 2 * 1024 * 1024,
  maxRedirects: 5,
};

const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);

/** Checks a URL a visitor typed. Throws `invalid_url` with a reason. */
export function parsePublicUrl(
  input: string,
  allowedPorts: string[] = DEFAULTS.allowedPorts,
): URL {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new PageFetchError('invalid_url', 'Not a valid URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new PageFetchError('invalid_url', 'Only http and https URLs work.');
  }
  if (url.username !== '' || url.password !== '') {
    throw new PageFetchError(
      'invalid_url',
      'URLs with a password are not allowed.',
    );
  }
  if (!allowedPorts.includes(url.port)) {
    throw new PageFetchError(
      'invalid_url',
      'Only the standard web ports work.',
    );
  }
  return url;
}

/**
 * A DNS lookup that refuses non-public addresses. It runs when the socket
 * connects, so the address that is checked is the address that is used.
 * Checking the name first and fetching after would let a DNS server answer
 * with a public address for the check and a private one for the fetch.
 */
function guardedLookup(
  isAllowed: (address: string) => boolean,
): LookupFunction {
  return (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) {
        callback(error, '', 0);
        return;
      }
      if (
        addresses.length === 0 ||
        addresses.some((a) => !isAllowed(a.address))
      ) {
        callback(
          new PageFetchError('blocked', `${hostname} is not a public address.`),
          '',
          0,
        );
        return;
      }
      if (options.all) {
        callback(null, addresses);
      } else {
        const [first] = addresses;
        callback(null, first?.address ?? '', first?.family ?? 4);
      }
    });
  };
}

function decoded(response: IncomingMessage): Readable {
  switch (response.headers['content-encoding']) {
    case 'gzip':
      return response.pipe(zlib.createGunzip());
    case 'deflate':
      return response.pipe(zlib.createInflate());
    case 'br':
      return response.pipe(zlib.createBrotliDecompress());
    default:
      return response;
  }
}

function charsetOf(contentType: string): string {
  const match = /charset=([^;]+)/i.exec(contentType);
  return match?.[1]?.trim().replace(/^"|"$/g, '') ?? 'utf-8';
}

function textOf(bytes: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

type Hop =
  | { type: 'redirect'; location: string }
  | { type: 'page'; page: Omit<FetchedPage, 'url'> };

function requestOnce(
  url: URL,
  signal: AbortSignal,
  isAllowed: (address: string) => boolean,
  maxBytes: number,
): Promise<Hop> {
  const client = url.protocol === 'https:' ? https : http;

  // Node skips the lookup when the host is already an IP address, so the
  // guarded lookup never sees it. Check it here. (IPv6 hosts have brackets.)
  const literal = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(literal) !== 0 && !isAllowed(literal)) {
    return Promise.reject(
      new PageFetchError('blocked', `${literal} is not a public address.`),
    );
  }

  return new Promise((resolve, reject) => {
    const request = client.get(
      url,
      {
        signal,
        lookup: guardedLookup(isAllowed),
        // One connection per request, so every connect runs the lookup.
        agent: false,
        headers: {
          'User-Agent': 'AiHelpCenterBot/0.1 (demo; reads one page on request)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const location = response.headers.location;
        if (status >= 300 && status < 400 && location) {
          response.resume();
          resolve({ type: 'redirect', location });
          return;
        }
        if (status < 200 || status >= 300) {
          response.resume();
          reject(
            new PageFetchError(
              'http_status',
              `The page answered ${status}.`,
              status,
            ),
          );
          return;
        }

        const contentType = response.headers['content-type'] ?? '';
        const mediaType = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
        const kind = HTML_TYPES.has(mediaType)
          ? 'html'
          : mediaType === 'text/plain'
            ? 'text'
            : null;
        if (!kind) {
          response.resume();
          reject(
            new PageFetchError('not_html', `Not a web page (${mediaType}).`),
          );
          return;
        }
        // Count bytes after decompression, so a small compressed body
        // cannot expand into a huge one. Past the limit, keep what was read:
        // the start of a page is usually its main content.
        const body = decoded(response);
        const chunks: Buffer[] = [];
        let size = 0;
        let done = false;
        const finish = (cut: boolean): void => {
          if (done) {
            return;
          }
          done = true;
          const bytes = Buffer.concat(chunks).subarray(0, maxBytes);
          resolve({
            type: 'page',
            page: { kind, cut, body: textOf(bytes, charsetOf(contentType)) },
          });
        };
        body.on('data', (chunk: Buffer) => {
          if (done) {
            return;
          }
          chunks.push(chunk);
          size += chunk.length;
          if (size >= maxBytes) {
            // At exactly the limit there may be more, so say it was cut.
            finish(true);
            body.destroy();
            response.destroy();
          }
        });
        body.on('end', () => {
          finish(false);
        });
        body.on('error', (error) => {
          reject(error);
        });
      },
    );
    request.on('error', reject);
  });
}

/**
 * Fetches one public web page for a visitor. Every hop of a redirect is
 * checked again: its URL, its port, and the address it connects to.
 */
export async function fetchPage(
  input: string,
  options: FetchPageOptions = {},
): Promise<FetchedPage> {
  const {
    isAllowedAddress = isPublicAddress,
    allowedPorts = DEFAULTS.allowedPorts,
    timeoutMs = DEFAULTS.timeoutMs,
    maxBytes = DEFAULTS.maxBytes,
    maxRedirects = DEFAULTS.maxRedirects,
  } = options;

  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;

  let url = parsePublicUrl(input, allowedPorts);
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    let result: Hop;
    try {
      result = await requestOnce(url, signal, isAllowedAddress, maxBytes);
    } catch (error) {
      if (error instanceof PageFetchError) {
        throw error;
      }
      if (timeout.aborted) {
        throw new PageFetchError('timeout', 'The page took too long to load.');
      }
      if (options.signal?.aborted) {
        throw error;
      }
      throw new PageFetchError('network', 'The page could not be loaded.');
    }

    if (result.type === 'page') {
      return { url: url.toString(), ...result.page };
    }
    let next: string;
    try {
      next = new URL(result.location, url).toString();
    } catch {
      throw new PageFetchError(
        'invalid_url',
        'The page redirects to a bad URL.',
      );
    }
    url = parsePublicUrl(next, allowedPorts);
  }
  throw new PageFetchError(
    'too_many_redirects',
    'The page redirects too many times.',
  );
}
