// Traces (testbed-spec section 6): OpenTelemetry SDK, OTLP/HTTP export, W3C traceparent, always sample.
// Spans are created by the app itself (server span per request, `link.resolve`, one client span per
// database statement), so names and attributes are exactly the contract's and don't depend on
// monkey-patching instrumentations.
import {
  context,
  propagation,
  SpanKind,
  SpanStatusCode,
  trace,
  type Span,
  type Tracer,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  TracerProvider,
  type SpanExporter,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace";
import type { Config } from "./config.js";

export const SERVICE_NAME = "shortlinks";
const TRACER_NAME = "shortlinks";

let provider: TracerProvider | undefined;
let contextReady = false;

export interface TracingOptions {
  /** Span processors to use instead of the OTLP export (tests: an in-memory exporter). */
  spanProcessors?: SpanProcessor[];
}

/** The resource attributes of testbed-spec section 6. */
export function resourceAttributes(config: Config): Record<string, string> {
  return {
    "service.name": SERVICE_NAME,
    "service.namespace": `testbed-${config.project}`,
    "service.version": config.version,
    "deployment.environment.name": config.appEnv,
    "testbed.project": config.project,
  };
}

/** The OTLP/HTTP span exporter for `OTEL_EXPORTER_OTLP_ENDPOINT`, or none when it is unset. */
export function otlpExporter(config: Config): SpanExporter | undefined {
  if (config.otelEndpoint === undefined) return undefined;
  return new OTLPTraceExporter({ url: `${config.otelEndpoint.replace(/\/+$/, "")}/v1/traces` });
}

/**
 * Starts tracing for this process (replaces an earlier provider). Spans are always created and
 * sampled, so log lines carry trace ids; they are exported only when `OTEL_EXPORTER_OTLP_ENDPOINT`
 * is set (or to the given processors).
 */
export function initTracing(config: Config, options: TracingOptions = {}): TracerProvider {
  if (!contextReady) {
    // Global context manager and propagator: set once per process.
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    propagation.setGlobalPropagator(new W3CTraceContextPropagator());
    contextReady = true;
  }
  let processors = options.spanProcessors;
  if (processors === undefined) {
    const exporter = otlpExporter(config);
    processors = exporter === undefined ? [] : [new BatchSpanProcessor({ exporter })];
  }
  provider = new TracerProvider({
    resource: resourceFromAttributes(resourceAttributes(config)),
    sampler: new AlwaysOnSampler(),
    spanProcessors: processors,
  });
  return provider;
}

/** Flushes and stops the current provider (no-op without one). */
export async function shutdownTracing(): Promise<void> {
  const p = provider;
  provider = undefined;
  await p?.shutdown();
}

/** The app's tracer; a no-op tracer while tracing is not initialised. */
export function tracer(): Tracer {
  return provider?.getTracer(TRACER_NAME) ?? trace.getTracer(TRACER_NAME);
}

/** `trace_id` and `span_id` of a span (hex, as exported), or nothing for a non-recording span. */
export function traceFields(span: Span | undefined): { trace_id?: string; span_id?: string } {
  const ctx = span?.spanContext();
  if (ctx === undefined || !trace.isSpanContextValid(ctx)) return {};
  return { trace_id: ctx.traceId, span_id: ctx.spanId };
}

/** Runs `fn` inside an internal span (status error when it throws). */
export async function withSpan<T>(name: string, fn: (span: Span) => Promise<T>): Promise<T> {
  return tracer().startActiveSpan(name, { kind: SpanKind.INTERNAL }, async (span) => {
    try {
      return await fn(span);
    } catch (err) {
      recordError(span, err);
      throw err;
    } finally {
      span.end();
    }
  });
}

/** Runs one database statement inside a client span (OTel database semantic conventions). */
export async function withDbSpan<T>(sql: string, queryName: string | undefined, fn: () => Promise<T>): Promise<T> {
  const operation = /^\s*([a-z]+)/i.exec(sql)?.[1]?.toUpperCase() ?? "QUERY";
  const attributes: Record<string, string> = {
    "db.system.name": "postgresql",
    "db.operation.name": operation,
    "db.query.text": sql,
  };
  if (queryName !== undefined) attributes["db.query.summary"] = `${operation} ${queryName}`;
  return tracer().startActiveSpan(operation, { kind: SpanKind.CLIENT, attributes }, async (span) => {
    try {
      return await fn();
    } catch (err) {
      recordError(span, err);
      throw err;
    } finally {
      span.end();
    }
  });
}

export function recordError(span: Span, err: unknown): void {
  const e = err instanceof Error ? err : new Error(String(err));
  span.recordException(e);
  span.setStatus({ code: SpanStatusCode.ERROR, message: e.message });
  span.setAttribute("error.type", e.name);
}
