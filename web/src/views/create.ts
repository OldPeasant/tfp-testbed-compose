// Create view: a form for the long URL and an optional slug; shows the new short link or the API's error.

import { ApiError, type ApiClient, type Link } from "../api.js";
import { h } from "../dom.js";
import { statsHref } from "../router.js";
import { errorText, type View } from "./common.js";

/** Which form field an API error belongs to; `null` = the form as a whole. */
export function errorField(err: unknown): "url" | "slug" | null {
  if (!(err instanceof ApiError)) return null;
  if (err.code === "invalid_url") return "url";
  if (err.code === "invalid_slug" || err.code === "slug_taken") return "slug";
  return null;
}

export function createView(api: ApiClient): View {
  const urlInput = h("input", {
    id: "url",
    name: "url",
    type: "url",
    required: true,
    placeholder: "https://example.com/a/long/address",
    autocomplete: "off",
    spellcheck: "false",
  });
  const slugInput = h("input", {
    id: "slug",
    name: "slug",
    type: "text",
    placeholder: "my-link",
    autocomplete: "off",
    spellcheck: "false",
    "aria-describedby": "slug-help",
  });
  const urlError = h("p", { id: "url-error", class: "field-error", hidden: true });
  const slugError = h("p", { id: "slug-error", class: "field-error", hidden: true });
  const formError = h("p", { class: "notice notice-error", role: "alert", hidden: true });
  const submit = h("button", { type: "submit" }, "Create short link");
  const result = h("div", { class: "result", "aria-live": "polite" });

  const form = h(
    "form",
    { class: "create-form", novalidate: true },
    h(
      "div",
      { class: "field" },
      h("label", { for: "url" }, "Long URL"),
      urlInput,
      urlError,
    ),
    h(
      "div",
      { class: "field" },
      h("label", { for: "slug" }, "Slug ", h("span", { class: "optional" }, "(optional)")),
      slugInput,
      h(
        "p",
        { id: "slug-help", class: "help" },
        "3 to 32 lowercase letters, digits or dashes. Leave it empty to get a random one.",
      ),
      slugError,
    ),
    formError,
    submit,
  );

  const clearErrors = () => {
    for (const [input, box] of [
      [urlInput, urlError],
      [slugInput, slugError],
    ] as const) {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-errormessage");
      setDescribedBy(input, box.id, false);
      box.hidden = true;
      box.textContent = "";
    }
    formError.hidden = true;
    formError.textContent = "";
  };

  const showError = (err: unknown) => {
    const field = errorField(err);
    const text = errorText(err);
    if (field === null) {
      formError.textContent = text;
      formError.hidden = false;
      return;
    }
    const [input, box] = field === "url" ? [urlInput, urlError] : [slugInput, slugError];
    box.textContent = text;
    box.hidden = false;
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-errormessage", box.id);
    // Not every screen reader announces `aria-errormessage`; `aria-describedby` is read on focus.
    setDescribedBy(input, box.id, true);
    input.focus();
  };

  let pending: Promise<void> = Promise.resolve();
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    clearErrors();
    result.replaceChildren();
    submit.disabled = true;
    submit.textContent = "Creating…";
    pending = api
      .createLink(urlInput.value.trim(), slugInput.value.trim())
      .then(
        (link) => {
          result.replaceChildren(created(link));
          form.reset();
        },
        (err: unknown) => {
          showError(err);
        },
      )
      .finally(() => {
        submit.disabled = false;
        submit.textContent = "Create short link";
      });
  });

  const el = h(
    "section",
    { class: "view view-create", "aria-labelledby": "view-title" },
    h("h1", { id: "view-title" }, "New short link"),
    form,
    result,
  );
  // `ready` is the last submission, so tests can await it after dispatching `submit`.
  return {
    el,
    get ready() {
      return pending;
    },
  };
}

/** Adds `id` to, or removes it from, the element's `aria-describedby`, keeping the other ids. */
function setDescribedBy(el: HTMLElement, id: string, on: boolean): void {
  const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((x) => x !== "" && x !== id);
  if (on) ids.push(id);
  if (ids.length > 0) el.setAttribute("aria-describedby", ids.join(" "));
  else el.removeAttribute("aria-describedby");
}

function created(link: Link): HTMLElement {
  return h(
    "div",
    { class: "created-link" },
    h("p", { class: "created-title" }, "Short link created"),
    h(
      "p",
      { class: "created-short" },
      h("a", { href: link.short_url, target: "_blank", rel: "noopener" }, link.short_url),
    ),
    h("p", { class: "created-target" }, "Goes to ", h("span", {}, link.url)),
    h("p", {}, h("a", { href: statsHref(link.slug) }, "See its hits")),
  );
}
