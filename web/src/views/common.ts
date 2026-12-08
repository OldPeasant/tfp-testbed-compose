import { ApiError } from "../api.js";
import { h } from "../dom.js";

/** A view: its element (shown at once, in a loading state) and a promise settled when it is filled. */
export interface View {
  el: HTMLElement;
  ready: Promise<void>;
}

export function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return "Something went wrong while showing this page. Reload to try again.";
}

export function errorBox(err: unknown): HTMLElement {
  return h("p", { class: "notice notice-error", role: "alert" }, errorText(err));
}

export function loading(text: string): HTMLElement {
  return h("p", { class: "loading", "aria-live": "polite" }, text);
}
