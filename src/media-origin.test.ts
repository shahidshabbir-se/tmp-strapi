import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import mediaOrigin from './middlewares/media-origin';

interface FakeFile {
  url?: string;
  formats?: Record<string, { url?: string }>;
}

interface FakeResource {
  accessLevel?: string | null;
  file?: FakeFile | null;
}

function fakeStrapi(resources: FakeResource[] | Error) {
  const findMany = mock.fn(async () => {
    if (resources instanceof Error) throw resources;
    return resources;
  });

  return {
    findMany,
    strapi: {
      db: {
        query: mock.fn(() => ({ findMany })),
      },
      log: {
        error: mock.fn(() => {}),
      },
    },
  };
}

function requestContext(path: string, headers: Record<string, string> = {}) {
  const next = mock.fn(async () => {});
  const responseHeaders: Record<string, string> = {};
  const ctx = {
    path,
    status: 200,
    body: undefined as unknown,
    get: (name: string) => headers[name.toLowerCase()] ?? '',
    set: (name: string, value: string) => {
      responseHeaders[name.toLowerCase()] = value;
    },
    vary: (name: string) => {
      const current = responseHeaders.vary;
      responseHeaders.vary = current ? `${current}, ${name}` : name;
    },
  };
  return { ctx, next, responseHeaders };
}

describe('media origin middleware', () => {
  let originalToken: string | undefined;
  let originalHistoricalUrls: string | undefined;

  beforeEach(() => {
    originalToken = process.env.MEDIA_ORIGIN_TOKEN;
    originalHistoricalUrls = process.env.RESTRICTED_MEDIA_HISTORICAL_URLS;
  });

  afterEach(() => {
    if (originalToken === undefined) {
      delete process.env.MEDIA_ORIGIN_TOKEN;
    } else {
      process.env.MEDIA_ORIGIN_TOKEN = originalToken;
    }
    if (originalHistoricalUrls === undefined) {
      delete process.env.RESTRICTED_MEDIA_HISTORICAL_URLS;
    } else {
      process.env.RESTRICTED_MEDIA_HISTORICAL_URLS = originalHistoricalUrls;
    }
  });

  it('keeps public and unreferenced uploads anonymous', async () => {
    const { strapi } = fakeStrapi([
      { accessLevel: 'public', file: { url: '/uploads/public-brief.pdf' } },
    ]);
    const handler = mediaOrigin({}, { strapi });
    const { ctx, next } = requestContext('/uploads/site-logo.png');

    await handler(ctx, next);

    assert.strictEqual(next.mock.callCount(), 1);
    assert.strictEqual(ctx.status, 200);
  });

  it('denies a restricted upload without the origin token', async () => {
    const { strapi } = fakeStrapi([
      {
        accessLevel: 'board_only',
        file: { url: '/uploads/restricted-minutes.pdf' },
      },
    ]);
    const handler = mediaOrigin({}, { strapi });
    const { ctx, next } = requestContext('/uploads/restricted-minutes.pdf');

    await handler(ctx, next);

    assert.strictEqual(next.mock.callCount(), 0);
    assert.strictEqual(ctx.status, 404);
    assert.strictEqual(ctx.body, 'Not Found');
  });

  it('allows a restricted upload with the configured origin token', async () => {
    process.env.MEDIA_ORIGIN_TOKEN = 'disposable-origin-token';
    const { strapi } = fakeStrapi([
      {
        accessLevel: 'member',
        file: { url: '/uploads/member-pack.pdf' },
      },
    ]);
    const handler = mediaOrigin({}, { strapi });
    const { ctx, next } = requestContext('/uploads/member-pack.pdf', {
      'x-media-origin-token': 'disposable-origin-token',
    });

    await handler(ctx, next);

    assert.strictEqual(next.mock.callCount(), 1);
    assert.strictEqual(ctx.status, 200);
  });

  it('marks token-authorized upload responses private and varies by token', async () => {
    process.env.MEDIA_ORIGIN_TOKEN = 'disposable-origin-token';
    const { strapi } = fakeStrapi([
      {
        accessLevel: 'member',
        file: { url: '/uploads/member-pack.pdf' },
      },
    ]);
    const handler = mediaOrigin({}, { strapi });
    const { ctx, next, responseHeaders } = requestContext(
      '/uploads/member-pack.pdf',
      { 'x-media-origin-token': 'disposable-origin-token' },
    );

    await handler(ctx, next);

    assert.strictEqual(next.mock.callCount(), 1);
    assert.strictEqual(responseHeaders['cache-control'], 'private, no-store');
    assert.strictEqual(responseHeaders.vary, 'X-Media-Origin-Token');
  });

  it('protects inventoried historical uploads that no current record references', async () => {
    process.env.RESTRICTED_MEDIA_HISTORICAL_URLS = [
      '/uploads/replaced-private.pdf',
      'https://cms.example.org/uploads/orphaned-private.pdf',
    ].join(',');
    const { strapi } = fakeStrapi([]);
    const handler = mediaOrigin({}, { strapi });

    for (const path of [
      '/uploads/replaced-private.pdf',
      '/uploads/orphaned-private.pdf',
    ]) {
      const { ctx, next } = requestContext(path);
      await handler(ctx, next);
      assert.strictEqual(next.mock.callCount(), 0, `${path} stays protected`);
      assert.strictEqual(ctx.status, 404);
    }

    const { ctx, next } = requestContext('/uploads/still-public.png');
    await handler(ctx, next);
    assert.strictEqual(next.mock.callCount(), 1);
  });

  it('denies a restricted upload with a wrong or missing configured token', async () => {
    process.env.MEDIA_ORIGIN_TOKEN = 'disposable-origin-token';
    const { strapi } = fakeStrapi([
      {
        accessLevel: 'member',
        file: { url: '/uploads/member-pack.pdf' },
      },
    ]);
    const handler = mediaOrigin({}, { strapi });
    const { ctx, next } = requestContext('/uploads/member-pack.pdf', {
      'x-media-origin-token': 'wrong-token',
    });

    await handler(ctx, next);

    assert.strictEqual(next.mock.callCount(), 0);
    assert.strictEqual(ctx.status, 404);
  });

  it('denies a restricted upload when no origin token is configured', async () => {
    delete process.env.MEDIA_ORIGIN_TOKEN;
    const { strapi } = fakeStrapi([
      {
        accessLevel: 'member',
        file: { url: '/uploads/member-pack.pdf' },
      },
    ]);
    const handler = mediaOrigin({}, { strapi });
    const { ctx, next } = requestContext('/uploads/member-pack.pdf', {
      'x-media-origin-token': 'anything',
    });

    await handler(ctx, next);

    assert.strictEqual(next.mock.callCount(), 0);
    assert.strictEqual(ctx.status, 404);
  });

  it('denies generated image formats that belong to a restricted upload', async () => {
    const { strapi } = fakeStrapi([
      {
        accessLevel: 'board_only',
        file: {
          url: '/uploads/restricted-board-photo.png',
          formats: {
            thumbnail: { url: '/uploads/thumbnail_restricted-board-photo.png' },
            small: { url: '/uploads/small_restricted-board-photo.png' },
          },
        },
      },
    ]);
    const handler = mediaOrigin({}, { strapi });
    const { ctx, next } = requestContext(
      '/uploads/thumbnail_restricted-board-photo.png',
    );

    await handler(ctx, next);

    assert.strictEqual(next.mock.callCount(), 0);
    assert.strictEqual(ctx.status, 404);
  });

  it('matches encoded request paths and absolute stored media URLs', async () => {
    const { strapi } = fakeStrapi([
      {
        accessLevel: 'member',
        file: {
          url: 'https://cms.example.org/uploads/private%20paper.pdf',
        },
      },
    ]);
    const handler = mediaOrigin({}, { strapi });
    const { ctx, next } = requestContext('/uploads/private%20paper.pdf');

    await handler(ctx, next);

    assert.strictEqual(next.mock.callCount(), 0);
    assert.strictEqual(ctx.status, 404);
  });

  it('fails closed when the resource lookup fails', async () => {
    const { strapi, findMany } = fakeStrapi(
      new Error('disposable database failure'),
    );
    const handler = mediaOrigin({}, { strapi });
    const { ctx, next } = requestContext('/uploads/public-looking.png');

    await handler(ctx, next);

    assert.strictEqual(findMany.mock.callCount(), 1);
    assert.strictEqual(next.mock.callCount(), 0);
    assert.strictEqual(ctx.status, 503);
    assert.strictEqual(ctx.body, 'Service Unavailable');
  });
});
