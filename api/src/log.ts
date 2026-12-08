// JSON logs (testbed-spec section 6): one object per line on stdout, fields `ts`, `level` (a word),
// `msg`, `service`, `version`, `env`, `project`, plus `trace_id`/`span_id` inside a request.
import { trace } from "@opentelemetry/api";
import { pino, type DestinationStream, type Logger } from "pino";
import type { Config } from "./config.js";
import { SERVICE_NAME, traceFields } from "./telemetry.js";

export type { Logger } from "pino";

/** Logger for the given settings; writes to stdout unless a destination is given (tests). */
export function createLogger(
  config: Pick<Config, "logLevel" | "version" | "appEnv" | "project">,
  destination?: DestinationStream,
): Logger {
  return pino(
    {
      level: config.logLevel,
      base: { service: SERVICE_NAME, version: config.version, env: config.appEnv, project: config.project },
      messageKey: "msg",
      timestamp: () => `,"ts":"${new Date().toISOString()}"`,
      formatters: { level: (label) => ({ level: label }) },
      // Inside a request (an active span), every line carries its trace and span id.
      mixin: () => traceFields(trace.getActiveSpan()),
    },
    destination ?? pino.destination({ dest: 1, sync: true }),
  );
}

/** The `error` field of an error log line: `error.type`, `error.message`, `error.stack`. */
export function errorFields(err: unknown): { error: { type: string; message: string; stack?: string } } {
  if (err instanceof Error) return { error: { type: err.name, message: err.message, stack: err.stack } };
  return { error: { type: typeof err, message: String(err) } };
}
