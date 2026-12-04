import fs from "node:fs/promises";
import path from "node:path";
import { CliExecutionError } from "../cli/douyinRunner.js";
import { normalizeSearchResponse, parseSearchQuery, ValidationError } from "../cli/normalizer.js";

const ALLOWED_IMAGE_HOST_SUFFIXES = Object.freeze([".douyinpic.com", ".byteimg.com"]);

const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
});

/**
 * Create an HTTP request handler with injected CLI runner and cache.
 * @param {{ runner: import('../cli/douyinRunner.js').DouyinCliRunner, cache: import('../cache/lruCache.js').LruCache, staticDir: string }} deps
 */
export function createRequestHandler({ runner, cache, staticDir }) {
  const resolvedStaticDir = path.resolve(staticDir);

  return async function handleRequest(req, res) {
    const startMs = Date.now();
    const requestUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = requestUrl.pathname;

    try {
      if (pathname === "/api/health" && req.method === "GET") {
        return sendJson(res, 200, { ok: true, cache: cache.getStats() }, startMs);
      }
      if (pathname === "/api/auth/status" && req.method === "GET") {
        return await handleAuthStatus(runner, res, startMs);
      }
      if (pathname === "/api/search" && req.method === "GET") {
        return await handleSearch(requestUrl.searchParams, runner, cache, res, startMs);
      }
      if (pathname === "/api/video/text" && req.method === "GET") {
        return await handleVideoText(requestUrl.searchParams, runner, cache, res, startMs);
      }
      if (pathname === "/api/image" && req.method === "GET") {
        return await handleImageProxy(requestUrl.searchParams, res);
      }
      if (pathname === "/api/cache/clear" && req.method === "POST") {
        const clearedEntries = cache.clear();
        return sendJson(res, 200, { ok: true, clearedEntries }, startMs);
      }
      if (req.method === "GET") {
        return await serveStaticFile(pathname, resolvedStaticDir, res);
      }
      return sendJson(res, 405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } }, startMs);
    } catch (error) {
      return handleRouteError(error, res, startMs);
    }
  };
}

async function handleAuthStatus(runner, res, startMs) {
  const rawStatus = await runner.getAuthStatus();
  const statusData = rawStatus?.data || {};
  const payload = {
    ok: true,
    loggedIn: Boolean(statusData.logged_in),
    credentialStatus: String(statusData.credential_status || "unknown"),
    expiresAt: String(statusData.expires_at || ""),
    needsReauth: Boolean(statusData.reauthorization_required)
  };
  return sendJson(res, 200, payload, startMs);
}

async function handleSearch(searchParams, runner, cache, res, startMs) {
  const queryParams = Object.fromEntries(searchParams.entries());
  const parsedQuery = parseSearchQuery(queryParams);
  const shouldBypassCache = queryParams.bypassCache === "1";
  const cacheKey = `search:${JSON.stringify(parsedQuery)}`;

  if (!shouldBypassCache) {
    const cachedResult = cache.get(cacheKey);
    if (cachedResult) {
      return sendJson(res, 200, { ok: true, cached: true, ...cachedResult }, startMs, "HIT");
    }
  }

  const cliResponse = await runner.search(parsedQuery);
  const normalized = normalizeSearchResponse(cliResponse, parsedQuery.mode);
  cache.set(cacheKey, normalized);
  return sendJson(res, 200, { ok: true, cached: false, ...normalized }, startMs, "MISS");
}

async function handleVideoText(searchParams, runner, cache, res, startMs) {
  const videoId = (searchParams.get("videoId") || "").trim();
  if (!/^\d+$/.test(videoId)) {
    throw new ValidationError("videoId must be a positive numeric string");
  }

  const cacheKey = `video-text:${videoId}`;
  const cachedText = cache.get(cacheKey);
  if (cachedText) {
    return sendJson(res, 200, { ok: true, cached: true, ...cachedText }, startMs, "HIT");
  }

  const cliResponse = await runner.getVideoText(videoId);
  const innerData = cliResponse?.data?.data || cliResponse?.data || {};
  const textPayload = {
    videoId,
    text: String(innerData.high_quality_text || ""),
    logId: String(cliResponse?.data?.log_id || "")
  };
  cache.set(cacheKey, textPayload);
  return sendJson(res, 200, { ok: true, cached: false, ...textPayload }, startMs, "MISS");
}

function isAllowedImageHost(hostname) {
  const lowerHost = hostname.toLowerCase();
  return ALLOWED_IMAGE_HOST_SUFFIXES.some((suffix) => lowerHost.endsWith(suffix));
}

async function handleImageProxy(searchParams, res) {
  const rawUrl = (searchParams.get("url") || "").trim();
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new ValidationError("Invalid image URL");
  }
  if (parsedUrl.protocol !== "https:" || !isAllowedImageHost(parsedUrl.hostname)) {
    throw new ValidationError("Image host is not in allowlist");
  }

  const upstream = await fetch(parsedUrl.toString(), {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(8000)
  });
  if (!upstream.ok) {
    res.writeHead(502);
    res.end();
    return;
  }
  const contentType = upstream.headers.get("content-type") || "image/jpeg";
  const imageBuffer = Buffer.from(await upstream.arrayBuffer());
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "public, max-age=3600",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(imageBuffer);
}

async function serveStaticFile(pathname, staticDir, res) {
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const candidatePath = path.resolve(staticDir, relativePath);

  if (!candidatePath.startsWith(staticDir)) {
    return sendJson(res, 403, { ok: false, error: { code: "FORBIDDEN", message: "Access denied" } });
  }

  try {
    const fileBuffer = await fs.readFile(candidatePath);
    const ext = path.extname(candidatePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(fileBuffer);
  } catch (err) {
    if (err?.code === "ENOENT") {
      return sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Resource not found" } });
    }
    throw err;
  }
}

function handleRouteError(error, res, startMs) {
  if (error instanceof ValidationError) {
    return sendJson(res, error.statusCode, {
      ok: false,
      error: { code: "VALIDATION_ERROR", message: error.message }
    }, startMs);
  }
  if (error instanceof CliExecutionError) {
    return sendJson(res, error.statusCode, {
      ok: false,
      error: { code: error.code, message: error.message, details: error.details }
    }, startMs);
  }
  console.error("[router] Unhandled error:", error);
  return sendJson(res, 500, {
    ok: false,
    error: { code: "INTERNAL_ERROR", message: "Internal server error" }
  }, startMs);
}

function sendJson(res, statusCode, body, startMs = Date.now(), cacheStatus = "") {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "X-Response-Time-Ms": String(Date.now() - startMs),
    "X-Content-Type-Options": "nosniff"
  };
  if (cacheStatus) {
    headers["X-Cache"] = cacheStatus;
  }
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(body));
}
