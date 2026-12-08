// Runtime configuration. `/config.js` (written by the web container at start from its environment,
// see web/docker/40-config-js.sh) sets `window.__APP_CONFIG__` before the app loads, so one image
// serves every environment.

export interface AppConfig {
  apiBaseUrl: string;
}

export class ConfigError extends Error {}

/** Reads `API_BASE_URL` from the object `/config.js` put on `window`. */
export function readConfig(source: unknown): AppConfig {
  const raw =
    typeof source === "object" && source !== null
      ? (source as Record<string, unknown>).API_BASE_URL
      : undefined;
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new ConfigError("API_BASE_URL is not set: /config.js did not provide it.");
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ConfigError(`API_BASE_URL is not a valid URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ConfigError(`API_BASE_URL must be an http or https URL: ${raw}`);
  }
  return { apiBaseUrl: url.href.replace(/\/+$/, "") };
}
