// Default for local development (`npm run -w web dev`): the API of `shortlinks serve` on its default port.
// The web image replaces this file at container start from API_BASE_URL (web/docker/40-config-js.sh).
window.__APP_CONFIG__ = { API_BASE_URL: "http://localhost:8080" };
