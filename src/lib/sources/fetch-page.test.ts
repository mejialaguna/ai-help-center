/** @jest-environment node */
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';

import { fetchPage, PageFetchError, parsePublicUrl } from './fetch-page';

import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FetchPageOptions } from './fetch-page';

// A local server stands in for a web site. It runs inside this test process
// on 127.0.0.1, so the tests turn off the address and port checks for it.
// The tests that check those guards use the real defaults.

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    switch (request.url) {
      case '/page':
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end('<h1>Hello</h1><p>Café</p>');
        return;
      case '/gzip':
        response.writeHead(200, {
          'Content-Type': 'text/html',
          'Content-Encoding': 'gzip',
        });
        response.end(gzipSync('<p>Packed</p>'));
        return;
      case '/redirect':
        response.writeHead(302, { Location: '/page' });
        response.end();
        return;
      case '/loop':
        response.writeHead(302, { Location: '/loop' });
        response.end();
        return;
      case '/to-file':
        response.writeHead(302, { Location: 'file:///etc/passwd' });
        response.end();
        return;
      case '/image':
        response.writeHead(200, { 'Content-Type': 'image/png' });
        response.end('png');
        return;
      case '/big':
        response.writeHead(200, { 'Content-Type': 'text/html' });
        response.end('x'.repeat(5000));
        return;
      case '/bomb':
        // Small on the wire, large after decompression.
        response.writeHead(200, {
          'Content-Type': 'text/html',
          'Content-Encoding': 'gzip',
        });
        response.end(gzipSync('x'.repeat(50_000)));
        return;
      case '/missing':
        response.writeHead(404, { 'Content-Type': 'text/html' });
        response.end('gone');
        return;
      case '/slow':
        // Never answers. The timeout must end the request.
        return;
      default:
        response.writeHead(500);
        response.end();
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

function local(extra: FetchPageOptions = {}): FetchPageOptions {
  return {
    isAllowedAddress: () => true,
    allowedPorts: [new URL(base).port],
    ...extra,
  };
}

async function failure(promise: Promise<unknown>): Promise<PageFetchError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof PageFetchError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected a PageFetchError');
}

describe('parsePublicUrl', () => {
  it.each([
    'not a url',
    'file:///etc/passwd',
    'ftp://example.com/file',
    'javascript:alert(1)',
    'https://user:secret@example.com/',
    'https://example.com:8080/',
  ])('refuses %s', (input) => {
    expect(() => parsePublicUrl(input)).toThrow(PageFetchError);
  });

  it('accepts a public https URL', () => {
    expect(parsePublicUrl(' https://example.com/help ').toString()).toBe(
      'https://example.com/help',
    );
  });
});

describe('fetchPage guards (real defaults)', () => {
  it.each([
    'http://localhost/',
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://10.0.0.1/',
  ])('blocks %s before it connects', async (url) => {
    expect((await failure(fetchPage(url))).code).toBe('blocked');
  });

  it('refuses a local server on a non-standard port', async () => {
    expect((await failure(fetchPage(`${base}/page`))).code).toBe('invalid_url');
  });

  it('blocks a local server when only the port check is lifted', async () => {
    const options = { allowedPorts: [new URL(base).port] };
    expect((await failure(fetchPage(`${base}/page`, options))).code).toBe(
      'blocked',
    );
  });
});

describe('fetchPage', () => {
  it('reads an HTML page and its charset', async () => {
    expect(await fetchPage(`${base}/page`, local())).toEqual({
      url: `${base}/page`,
      kind: 'html',
      body: '<h1>Hello</h1><p>Café</p>',
      cut: false,
    });
  });

  it('decompresses gzip', async () => {
    expect((await fetchPage(`${base}/gzip`, local())).body).toBe(
      '<p>Packed</p>',
    );
  });

  it('follows a redirect and reports the final URL', async () => {
    expect((await fetchPage(`${base}/redirect`, local())).url).toBe(
      `${base}/page`,
    );
  });

  it('stops a redirect loop', async () => {
    expect((await failure(fetchPage(`${base}/loop`, local()))).code).toBe(
      'too_many_redirects',
    );
  });

  it('checks the URL of every redirect', async () => {
    expect((await failure(fetchPage(`${base}/to-file`, local()))).code).toBe(
      'invalid_url',
    );
  });

  it('refuses a file that is not a web page', async () => {
    expect((await failure(fetchPage(`${base}/image`, local()))).code).toBe(
      'not_html',
    );
  });

  it('keeps the start of a page over the size limit', async () => {
    const page = await fetchPage(`${base}/big`, local({ maxBytes: 1000 }));
    expect(page.cut).toBe(true);
    expect(page.body).toBe('x'.repeat(1000));
  });

  it('counts size after decompression', async () => {
    const page = await fetchPage(`${base}/bomb`, local({ maxBytes: 10_000 }));
    expect(page.cut).toBe(true);
    expect(page.body).toHaveLength(10_000);
  });

  it('reports an error status', async () => {
    const error = await failure(fetchPage(`${base}/missing`, local()));
    expect(error.code).toBe('http_status');
    expect(error.status).toBe(404);
  });

  it('gives up on a page that does not answer', async () => {
    const error = await failure(
      fetchPage(`${base}/slow`, local({ timeoutMs: 200 })),
    );
    expect(error.code).toBe('timeout');
  });
});
