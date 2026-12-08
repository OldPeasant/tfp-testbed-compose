// Fault injection (testbed-spec section 5): settings read at startup, all off by default.
import type { FaultConfig } from "./config.js";

/** The settings as `FAULT_*` names, for the startup log line. */
export function faultSettings(faults: FaultConfig): Record<string, string | number> {
  return {
    FAULT_ERROR_RATE: faults.errorRate,
    FAULT_LATENCY_MS: faults.latencyMs,
    FAULT_LATENCY_JITTER_MS: faults.latencyJitterMs,
    FAULT_SLOW_QUERY_MS: faults.slowQueryMs,
    FAULT_ROUTES: faults.routes,
  };
}

/** The route templates faults may apply to (never /healthz, /readyz, /version, /metrics). */
const API_ROUTES = new Set(["/api/links", "/api/links/{slug}", "/api/links/{slug}/stats", "/api/stats"]);
export const RESOLVE_ROUTE = "/r/{slug}";

/** Whether the faults apply to a request on this route template. */
export function faultsApply(faults: FaultConfig, route: string): boolean {
  if (route === RESOLVE_ROUTE) return true;
  return faults.routes === "all" && API_ROUTES.has(route);
}

/** The longest delay setTimeout honours; Node replaces anything above it with 1 ms. */
export const MAX_LATENCY_MS = 2_147_483_647;

/**
 * This request's injected latency in ms (0 = none): the fixed part plus a uniform 0..jitter,
 * capped at MAX_LATENCY_MS so a valid latency + jitter combination never collapses to 1 ms.
 */
export function latencyFor(faults: FaultConfig, random: () => number = Math.random): number {
  const delay = faults.latencyMs + (faults.latencyJitterMs > 0 ? random() * faults.latencyJitterMs : 0);
  return Math.min(delay, MAX_LATENCY_MS);
}

/** Whether this request gets the injected error. */
export function errorFor(faults: FaultConfig, random: () => number = Math.random): boolean {
  return faults.errorRate > 0 && random() < faults.errorRate;
}
