// Entry point: mounts the app with the configuration `/config.js` put on `window`.
import "./style.css";
import { mount } from "./app.js";

declare global {
  interface Window {
    __APP_CONFIG__?: unknown;
  }
}

const root = document.querySelector<HTMLElement>("#app");
if (root) mount(root, window.__APP_CONFIG__);
