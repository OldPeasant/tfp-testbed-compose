import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Context, type Span } from "@opentelemetry/api";
import type pg from "pg";
import { loadConfig, type Config } from "./config.js";
import { createPool, setQueryObserver, type QueryObserver } from "./db.js";
import { errorFor, faultsApply, latencyFor } from "./faults.js";
import { createLogger, errorFields, type Logger } from "./log.js";
import { createMetrics, routeTemplate, UNOBSERVED_ROUTES, type FaultKind, type Metrics } from "./metrics.js";
import { recordError, traceFields, tracer } from "./telemetry.js";
import {
  generateSlug,
  getLink,
  globalStats,
  insertLink,
  isValidClientSlug,
  isValidUrl,
  linkStats,
  listLinks,
  resolveAndRecordHit,
  toLink,
} from "./links.js";
import { isMigrated } from "./migrate.js";

export interface AppOptions {
  config?: Config;
  /** Database pool; without it one is created from `config.databaseUrl` (and closed with the app). */
  pool?: pg.Pool;
  /** JSON logger; default: stdout (testbed-spec section 6). */
  logger?: Logger;
  /** Prometheus metrics; default: a fresh registry. */
  metrics?: Metrics;
}

/** Per-request signal state: the server span, the route template and the faults injected. */
interface RequestSignals {
  span: Span;
  route: string;
  faults: FaultKind[];
}

/** An API error: `{"error": code, "message": message}` with the status (testbed-spec section 2). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function sendError(reply: FastifyReply, status: number, code: string, message: string): FastifyReply {
  return reply.code(status).type("application/json; charset=utf-8").send({ error: code, message });
}

/** Known paths and their methods. Others on these paths: 405; other paths: 404. */
const ROUTES: Record<string, string[]> = {
  "/api/links": ["GET", "POST"],
  "/api/links/:slug": ["GET"],
  "/api/links/:slug/stats": ["GET"],
  "/api/stats": ["GET"],
  "/r/:slug": ["GET"],
  "/healthz": ["GET"],
  "/readyz": ["GET"],
  "/version": ["GET"],
  "/metrics": ["GET"],
};

/** Body parser errors that mean "the body is not a JSON object" (no url in it): 400 invalid_url. */
const BODY_SHAPE_ERRORS = new Set([
  "FST_ERR_CTP_INVALID_MEDIA_TYPE",
  "FST_ERR_CTP_EMPTY_JSON_BODY",
  "FST_ERR_CTP_INVALID_JSON_BODY",
]);

/**
 * The Location value for a stored URL. Stored URLs are kept as given; one with characters that are
 * not allowed in a header (non-ASCII, tab, CR/LF, space) is sent in its percent-encoded WHATWG form.
 */
function locationFor(url: string): string {
  return /^[\x21-\x7e]*$/.test(url) ? url : new URL(url).href;
}

/** The request path without the query string. */
function pathOf(request: FastifyRequest): string {
  return request.url.split("?")[0] ?? request.url;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/** Parses a paging parameter: absent -> fallback; otherwise a decimal integer in [min, max]. */
function pagingParam(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d{1,15}$/.test(value)) throw invalidPaging();
  const n = Number(value);
  if (n < min || n > max) throw invalidPaging();
  return n;
}

function invalidPaging(): ApiError {
  return new ApiError(400, "invalid_paging", `limit must be 1-${MAX_LIMIT}, offset >= 0`);
}

/**
 * Builds the HTTP app without listening, so tests can use `app.inject()`.
 * Metrics, logs and traces (tbb-signals) and faults (tbb-faults) hook in here.
 */
export function buildApp(options: AppOptions = {}): FastifyInstance {
  const config = options.config ?? loadConfig();
  const logger = options.logger ?? createLogger(config);
  const metrics = options.metrics ?? createMetrics(config);
  // Fastify's own logger stays off: the request and error lines below are the contract's.
  const app = Fastify({
    logger: false,
    // Path parameters are slugs (at most 32 characters), but an over-long one must still be routed, so
    // that it gets the normal 404 (unknown slug), 405 (wrong method) or 204 (preflight) and the app's
    // hooks. Node's HTTP parser rejects a request line over its max header size (16384 bytes by
    // default), so over HTTP no parameter reaches this limit.
    routerOptions: { maxParamLength: 16384 },
    // Errors Fastify answers before routing (e.g. FST_ERR_BAD_URL) use the contract error format too.
    // They run no hooks, so the signals are started and finished here (route `unmatched`).
    frameworkErrors: (err, request, reply) => {
      if (!signals.has(request)) {
        const started = performance.now();
        startSignals(request, "unmatched");
        reply.raw.once("finish", () => finishSignals(request, reply.statusCode, performance.now() - started));
        reply.raw.once("close", () => signals.get(request)?.span.end());
      }
      applyCors(request, reply);
      if (err.code === "FST_ERR_MAX_PARAM_LENGTH") {
        // Defensive fallback, reachable only without Node's parser limit (app.inject, or a raised
        // --max-http-header-size): an over-long slug is just an unknown slug.
        void sendError(reply, 404, "not_found", `no route for ${request.method} ${request.url.split("?")[0]}`);
        return;
      }
      const status = typeof err.statusCode === "number" && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 400;
      void sendError(reply, status, "bad_request", err.message);
    },
  });

  // Signals (testbed-spec section 6): a server span per request, the request log line and the HTTP
  // metrics. Registered before every route and hook, so they cover 404, 405 and preflight answers too.
  const signals = new WeakMap<FastifyRequest, RequestSignals>();
  /** Starts the request's server span: named by method and route template, or by method if unmatched. */
  function startSignals(request: FastifyRequest, route: string): { span: Span; parent: Context } {
    const matched = route !== "unmatched";
    const parent = propagation.extract(ROOT_CONTEXT, request.headers);
    const span = tracer().startSpan(
      matched ? `${request.method} ${route}` : request.method,
      {
        kind: SpanKind.SERVER,
        attributes: {
          "http.request.method": request.method,
          "url.path": pathOf(request),
          "url.scheme": request.protocol,
          ...(matched ? { "http.route": route } : {}),
        },
      },
      parent,
    );
    signals.set(request, { span, route, faults: [] });
    return { span, parent };
  }
  /** Ends the server span and records the HTTP metrics and the request log line, once per request. */
  function finishSignals(request: FastifyRequest, status: number, durationMs: number): void {
    const state = signals.get(request);
    if (state === undefined) return;
    signals.delete(request);
    state.span.setAttribute("http.response.status_code", status);
    if (status >= 500) state.span.setStatus({ code: SpanStatusCode.ERROR });
    state.span.end();
    if (UNOBSERVED_ROUTES.has(state.route)) return;
    metrics.observeRequest(request.method, state.route, status, durationMs / 1000);
    logger[status >= 500 ? "error" : "info"](
      {
        ...traceFields(state.span),
        method: request.method,
        route: state.route,
        path: pathOf(request),
        status,
        duration_ms: Math.round(durationMs * 1000) / 1000,
        ...(state.faults.length > 0 ? { fault: state.faults.join(",") } : {}),
      },
      "request",
    );
  }
  app.addHook("onRequest", (request, _reply, done) => {
    const { span, parent } = startSignals(request, routeTemplate(request.routeOptions.url));
    context.with(trace.setSpan(parent, span), done);
  });

  // Fault injection (testbed-spec section 5): latency, then the injected error, before any body
  // parsing or database work. Only on the routes' own methods (not 405, preflight or unknown paths),
  // and never on /healthz, /readyz, /version, /metrics.
  const faults = config.faults;
  metrics.faultsActive.set({ fault: "error_rate" }, faults.errorRate);
  metrics.faultsActive.set({ fault: "latency_ms" }, faults.latencyMs);
  metrics.faultsActive.set({ fault: "latency_jitter_ms" }, faults.latencyJitterMs);
  metrics.faultsActive.set({ fault: "slow_query_ms" }, faults.slowQueryMs);
  /** Records an injected fault: counter, span attribute `testbed.fault` and the log field `fault`. */
  function markFault(request: FastifyRequest, kind: FaultKind): void {
    const state = signals.get(request);
    metrics.faultsInjected.inc({ fault: kind });
    if (state === undefined) return;
    state.faults.push(kind);
    state.span.setAttribute("testbed.fault", state.faults.join(","));
  }
  app.addHook("onRequest", async (request, reply) => {
    const state = signals.get(request);
    if (state === undefined || !faultsApply(faults, state.route)) return;
    const methods = ROUTES[request.routeOptions.url ?? ""] ?? [];
    if (!methods.includes(request.method) && !(request.method === "HEAD" && methods.includes("GET"))) return;
    const delay = latencyFor(faults);
    if (delay > 0) {
      markFault(request, "latency");
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    if (errorFor(faults)) {
      markFault(request, "error");
      return sendError(reply, 500, "injected_fault", "injected fault");
    }
  });

  // Handlers run inside the request's span context (body parsing may have left it), so database and
  // `link.resolve` spans are its children and log lines carry its ids.
  app.addHook("onRoute", (route) => {
    const handler = route.handler;
    route.handler = function (this: FastifyInstance, request, reply) {
      const state = signals.get(request);
      if (state === undefined) return handler.call(this, request, reply);
      return context.with(trace.setSpan(context.active(), state.span), () => handler.call(this, request, reply));
    };
  });
  app.addHook("onResponse", async (request, reply) => {
    finishSignals(request, reply.statusCode, reply.elapsedTime);
  });
  app.addHook("onRequestAbort", (request, done) => {
    signals.get(request)?.span.end();
    done();
  });

  // Database time per logical query. The observer is process-wide: the latest app owns it, and
  // closing it hands it back to the previous one (tests build several apps in one process).
  const observeQuery: QueryObserver = (name, seconds) => metrics.dbQueryDuration.observe({ query: name }, seconds);
  const previousObserver = setQueryObserver(observeQuery);
  app.addHook("onClose", (_instance, done) => {
    setQueryObserver(previousObserver, observeQuery);
    done();
  });

  let pool = options.pool;
  if (pool === undefined && config.databaseUrl !== undefined) {
    const own = createPool(config.databaseUrl);
    pool = own;
    app.addHook("onClose", async () => own.end());
  }
  const db = (): pg.Pool => {
    if (pool === undefined) throw new Error("DATABASE_URL is not set");
    return pool;
  };

  // CORS (testbed-spec section 2): only for the origins in CORS_ORIGINS.
  const allowed = new Set(config.corsOrigins);
  function applyCors(request: FastifyRequest, reply: FastifyReply): void {
    const origin = request.headers.origin;
    if (origin !== undefined && allowed.has(origin)) {
      reply.header("access-control-allow-origin", origin);
      reply.header("access-control-expose-headers", "Location");
    }
    if (allowed.size > 0) reply.header("vary", "Origin");
  }
  app.addHook("onSend", async (request, reply) => {
    applyCors(request, reply);
  });

  app.setNotFoundHandler((request, reply) =>
    sendError(reply, 404, "not_found", `no route for ${request.method} ${request.url.split("?")[0]}`),
  );

  app.setErrorHandler((err: unknown, request, reply) => {
    if (err instanceof ApiError) return sendError(reply, err.status, err.code, err.message);
    const e = err as { statusCode?: number; code?: string; message?: string };
    const isCreate = request.method === "POST" && request.routeOptions.url === "/api/links";
    if (isCreate && typeof e.code === "string" && BODY_SHAPE_ERRORS.has(e.code)) {
      // Body that isn't a JSON object (bad JSON, wrong content type, empty): there is no url in it.
      return sendError(reply, 400, "invalid_url", `request body must be a JSON object with "url": ${e.message ?? ""}`);
    }
    if (typeof e.statusCode === "number" && e.statusCode >= 400 && e.statusCode < 500) {
      return sendError(reply, e.statusCode, "bad_request", e.message ?? "bad request");
    }
    const span = signals.get(request)?.span;
    if (span !== undefined) recordError(span, err);
    logger.error({ ...traceFields(span), ...errorFields(err) }, "unhandled error");
    return sendError(reply, 500, "internal_error", "internal error");
  });

  // Wrong method on a known path: 405 with Allow. OPTIONS: CORS preflight. Every method Fastify routes
  // (incl. TRACE and QUERY) other than the route's own, HEAD (with GET) and OPTIONS answers 405.
  const allMethods = app.supportedMethods.filter((m) => m !== "OPTIONS");
  for (const [url, methods] of Object.entries(ROUTES)) {
    const allowHeader = [...methods, ...(methods.includes("GET") ? ["HEAD"] : []), "OPTIONS"].join(", ");
    const others = allMethods.filter((m) => !methods.includes(m) && !(m === "HEAD" && methods.includes("GET")));
    // Answered in onRequest, before the body is parsed: a malformed body must not turn 405 into 400.
    app.route({
      method: others,
      url,
      onRequest: async (request, reply) =>
        sendError(reply.header("allow", allowHeader), 405, "method_not_allowed", `${request.method} is not allowed here`),
      handler: () => {
        throw new Error("unreachable: answered in onRequest");
      },
    });
    // Preflight, also answered in onRequest: a body (malformed or not) must not turn 204 into 400.
    app.route({
      method: "OPTIONS",
      url,
      onRequest: async (_request, reply) => {
        reply.header("allow", allowHeader);
        reply.header("access-control-allow-methods", methods.join(", "));
        reply.header("access-control-allow-headers", "Content-Type");
        reply.header("access-control-max-age", "600");
        return reply.code(204).send();
      },
      handler: () => {
        throw new Error("unreachable: answered in onRequest");
      },
    });
  }

  app.get("/healthz", () => ({ status: "ok" }));

  app.get("/readyz", async (_request, reply) => {
    try {
      if (await isMigrated(db())) return { status: "ok" };
      return sendError(reply, 503, "not_ready", "database is not migrated");
    } catch {
      return sendError(reply, 503, "not_ready", "database is not reachable");
    }
  });

  app.get("/metrics", async (_request, reply) =>
    reply.type(metrics.registry.contentType).send(await metrics.registry.metrics()),
  );

  app.get("/version",() => ({
    version: config.version,
    commit: config.commit,
    env: config.appEnv,
    project: config.project,
  }));

  app.post("/api/links", async (request: FastifyRequest, reply) => {
    const body = request.body;
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new ApiError(400, "invalid_url", 'request body must be a JSON object with "url"');
    }
    const { url, slug } = body as { url?: unknown; slug?: unknown };
    if (!isValidUrl(url)) {
      throw new ApiError(400, "invalid_url", "url must be an absolute http or https URL of at most 2048 characters");
    }
    let row;
    if (slug !== undefined && slug !== null) {
      if (!isValidClientSlug(slug)) {
        throw new ApiError(
          400,
          "invalid_slug",
          "slug must match ^[a-z0-9][a-z0-9-]{2,31}$ and must not start with seed-",
        );
      }
      row = await insertLink(db(), slug, url);
      if (row === null) throw new ApiError(409, "slug_taken", `slug ${slug} is taken`);
    } else {
      // Generated slugs never start with "seed-" (7 characters without a dash). Retry on collision.
      for (let attempt = 0; attempt < 10 && !row; attempt++) {
        row = await insertLink(db(), generateSlug(), url);
      }
      if (!row) throw new Error("could not generate a free slug");
    }
    metrics.linksCreated.inc();
    return reply
      .code(201)
      .header("location", `/api/links/${row.slug}`)
      .send(toLink(row, config.baseUrl));
  });

  app.get("/api/links", async (request) => {
    const query = request.query as Record<string, unknown>;
    const limit = pagingParam(query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT);
    const offset = pagingParam(query.offset, 0, 0, Number.MAX_SAFE_INTEGER);
    const { rows, total } = await listLinks(db(), limit, offset);
    return { items: rows.map((r) => toLink(r, config.baseUrl)), total, limit, offset };
  });

  app.get("/api/links/:slug", async (request) => {
    const { slug } = request.params as { slug: string };
    const row = await getLink(db(), slug);
    if (row === null) throw new ApiError(404, "not_found", `no link ${slug}`);
    return toLink(row, config.baseUrl);
  });

  app.get("/api/links/:slug/stats", async (request) => {
    const { slug } = request.params as { slug: string };
    const stats = await linkStats(db(), slug);
    if (stats === null) throw new ApiError(404, "not_found", `no link ${slug}`);
    return stats;
  });

  app.get("/api/stats", async () => {
    const stats = await globalStats(db());
    return { ...stats, top: stats.top.map((r) => toLink(r, config.baseUrl)) };
  });

  app.get("/r/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const header = (name: string): string | undefined => {
      const v = request.headers[name];
      return Array.isArray(v) ? v[0] : v;
    };
    const slowQueryMs = config.faults.slowQueryMs;
    if (slowQueryMs > 0) markFault(request, "slow_query");
    const url = await resolveAndRecordHit(db(), slug, header("user-agent"), header("referer"), slowQueryMs);
    metrics.redirects.inc({ result: url === null ? "not_found" : "found" });
    if (url === null) throw new ApiError(404, "not_found", `no link ${slug}`);
    return reply.code(302).header("location", locationFor(url)).send();
  });

  return app;
}
