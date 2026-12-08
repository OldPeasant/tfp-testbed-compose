import Fastify, { type FastifyInstance } from "fastify";

/**
 * Builds the HTTP app without listening, so tests can use `app.inject()`.
 * Routes of testbed-spec section 2 are added by later tasks (tbb-api, tbb-signals, tbb-faults).
 */
export function buildApp(): FastifyInstance {
  // Logging (pino, JSON on stdout) is configured by tbb-signals; off until then.
  const app = Fastify({ logger: false });

  // Liveness: never touches the database.
  app.get("/healthz", () => ({ status: "ok" }));

  return app;
}
