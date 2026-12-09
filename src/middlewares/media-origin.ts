import crypto from 'node:crypto';
import path from 'node:path';

/**
 * Protect restricted uploaded bytes at the CMS origin.
 *
 * Strapi serves every local upload from `/uploads/*` without per-file
 * authorization. The portal proxy is not enough: a previously shared media URL
 * would still return the file. This middleware classifies an upload as
 * restricted when a non-public `private-resource` record references it (or one
 * of its generated image formats), then requires the server-only origin token.
 *
 * Public resources, unreferenced site assets, and public media stay anonymous.
 * A missing token, an unknown upload when the lookup fails, or a malformed
 * upload path all fail closed.
 */

const UPLOAD_PREFIX = '/uploads/';
const TOKEN_HEADER = 'x-media-origin-token';
const TOKEN_ENV = 'MEDIA_ORIGIN_TOKEN';
const HISTORICAL_URLS_ENV = 'RESTRICTED_MEDIA_HISTORICAL_URLS';

interface UploadFile {
  url?: string | null;
  formats?: Record<string, { url?: string | null } | null> | null;
}

interface PrivateResourceRow {
  accessLevel?: string | null;
  file?: UploadFile | null;
}

interface StrapiLike {
  db: {
    query: (uid: string) => {
      findMany: (params?: unknown) => Promise<unknown[]>;
    };
  };
  log?: {
    error?: (...args: unknown[]) => void;
  };
}

interface ContextLike {
  path: string;
  status: number;
  body?: unknown;
  get: (name: string) => string;
  set: (name: string, value: string) => void;
  vary?: (name: string) => void;
}

/** Canonical `/uploads/...` path for a request path or stored media URL. */
function toUploadPath(value: string | null | undefined): string | null {
  if (!value) return null;

  let pathname = value;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(pathname)) {
    try {
      pathname = new URL(pathname).pathname;
    } catch {
      return null;
    }
  }

  pathname = pathname.split(/[?#]/, 1)[0] ?? '';

  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const normalized = path.posix.normalize(pathname);
  return normalized.startsWith(UPLOAD_PREFIX) ? normalized : null;
}

/** Exact historical upload paths that must stay protected after a file is replaced. */
function configuredHistoricalUploadPaths(): Set<string> {
  const configured = process.env[HISTORICAL_URLS_ENV]?.trim();
  const paths = new Set<string>();
  if (!configured) return paths;

  for (const entry of configured.split(/[,\n]/)) {
    const uploadPath = toUploadPath(entry.trim());
    if (uploadPath) paths.add(uploadPath);
  }

  return paths;
}

function looksLikeUploadPath(requestPath: string): boolean {
  return (
    requestPath.startsWith(UPLOAD_PREFIX) ||
    requestPath === '/uploads' ||
    requestPath.startsWith('/uploads%')
  );
}

function collectUploadPaths(
  file: UploadFile | null | undefined,
  paths: Set<string>,
) {
  if (!file) return;

  const candidates = [
    file.url,
    ...Object.values(file.formats ?? {}).map((format) => format?.url),
  ];

  for (const candidate of candidates) {
    const uploadPath = toUploadPath(candidate);
    if (uploadPath) paths.add(uploadPath);
  }
}

/**
 * Classify the private upload paths once per anonymous upload request.
 *
 * This reads every non-public private-resource row and its file relation. The
 * collection is small and editorial, and a token-authenticated proxy fetch never
 * reaches this path. A cache is deliberately not used: ADR 0010 requires an
 * audience change or deactivation to take effect on the next request, and a
 * stale classification could keep serving restricted bytes. The tradeoff and the
 * condition for revisiting it are recorded in docs/portal-review-followups.md.
 */
async function loadRestrictedUploadPaths(
  strapi: StrapiLike,
): Promise<Set<string>> {
  const rows = (await strapi.db
    .query('api::private-resource.private-resource')
    .findMany({ populate: { file: true } })) as PrivateResourceRow[];

  const restrictedPaths = new Set<string>();

  for (const row of rows) {
    if (row?.accessLevel === 'public') continue;

    // A missing relation means the CMS answer cannot be classified safely.
    if (row?.file === undefined) {
      throw new Error(
        'Private resource file relation was not populated; refusing to classify uploads',
      );
    }

    collectUploadPaths(row.file, restrictedPaths);
  }

  return restrictedPaths;
}

function isOriginTokenValid(ctx: ContextLike): boolean {
  const expected = process.env[TOKEN_ENV];
  if (!expected) return false;

  const presented = ctx.get(TOKEN_HEADER);
  if (!presented) return false;

  const expectedBytes = Buffer.from(expected);
  const presentedBytes = Buffer.from(presented);
  return (
    expectedBytes.length === presentedBytes.length &&
    crypto.timingSafeEqual(expectedBytes, presentedBytes)
  );
}

function notFound(ctx: ContextLike) {
  ctx.status = 404;
  ctx.body = 'Not Found';
}

export default (_config: unknown, { strapi }: { strapi: StrapiLike }) => {
  return async (ctx: ContextLike, next: () => Promise<void>) => {
    const requestPath = toUploadPath(ctx.path);

    if (!requestPath) {
      // A malformed or encoded upload path must not slip past the guard.
      if (looksLikeUploadPath(ctx.path)) {
        notFound(ctx);
        return;
      }
      return next();
    }

    if (isOriginTokenValid(ctx)) {
      await next();
      // The document proxy is the only caller expected to send this token. A
      // shared cache must not reuse its restricted response for anonymous or
      // differently-authorized requests.
      ctx.set('Cache-Control', 'private, no-store');
      if (typeof ctx.vary === 'function') {
        ctx.vary('X-Media-Origin-Token');
      } else {
        ctx.set('Vary', 'X-Media-Origin-Token');
      }
      return;
    }

    let restrictedPaths: Set<string>;
    try {
      restrictedPaths = await loadRestrictedUploadPaths(strapi);
      for (const historicalPath of configuredHistoricalUploadPaths()) {
        restrictedPaths.add(historicalPath);
      }
    } catch (err) {
      strapi.log?.error?.(
        '[Media Origin] Failed to classify uploaded media; refusing the request:',
        err instanceof Error ? err.message : err,
      );
      ctx.status = 503;
      ctx.body = 'Service Unavailable';
      return;
    }

    if (!restrictedPaths.has(requestPath)) {
      return next();
    }

    notFound(ctx);
  };
};
