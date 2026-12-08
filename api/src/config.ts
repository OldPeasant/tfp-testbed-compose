// Settings read at startup from the environment (testbed-spec section 6).
// Fault settings (section 5) are parsed by tbb-faults; signals settings by tbb-signals.

export interface Config {
  /** Unset in tests that don't need a database. */
  databaseUrl: string | undefined;
  /** Prefix of `short_url`, without a trailing slash. */
  baseUrl: string;
  corsOrigins: string[];
  appEnv: string;
  version: string;
  commit: string;
  project: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nonEmpty = (v: string | undefined): string | undefined => (v === undefined || v === "" ? undefined : v);
  return {
    databaseUrl: nonEmpty(env.DATABASE_URL),
    baseUrl: (nonEmpty(env.BASE_URL) ?? `http://localhost:${nonEmpty(env.PORT) ?? "8080"}`).replace(/\/+$/, ""),
    corsOrigins: (env.CORS_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter((o) => o !== ""),
    appEnv: nonEmpty(env.APP_ENV) ?? "unknown",
    version: nonEmpty(env.APP_VERSION) ?? "unknown",
    commit: nonEmpty(env.APP_COMMIT) ?? "unknown",
    project: nonEmpty(env.TESTBED_PROJECT) ?? "b",
  };
}
