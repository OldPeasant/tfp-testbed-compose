// Placeholder entry point; the views (list, create, stats) are task tbb-web.
export function title(): string {
  return "Short links";
}

const root = document.querySelector<HTMLElement>("#app");
if (root) root.textContent = title();
