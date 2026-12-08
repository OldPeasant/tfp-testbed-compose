// Stats view of one link: total hits, last hit and the hits of the last 7 UTC days as bars.

import type { ApiClient, Link, LinkStats } from "../api.js";
import { h } from "../dom.js";
import { barHeights, formatCount, formatDateTime, formatDay } from "../format.js";
import { listHref } from "../router.js";
import { errorBox, loading, type View } from "./common.js";

export function statsView(api: ApiClient, slug: string): View {
  const el = h("section", { class: "view view-stats", "aria-labelledby": "view-title" });
  el.append(h("h1", { id: "view-title", class: "slug-title" }, slug), loading("Loading hits…"));
  // `.catch` after `.then`: a render failure (an answer of the wrong shape) also ends in the error box.
  const ready = Promise.all([api.linkStats(slug), api.getLink(slug)])
    .then(([stats, link]) => {
      el.replaceChildren(...renderStats(stats, link));
    })
    .catch((err: unknown) => {
      el.replaceChildren(
        h("h1", { id: "view-title", class: "slug-title" }, slug),
        errorBox(err),
        h("p", {}, h("a", { href: listHref() }, "Back to all links")),
      );
    });
  return { el, ready };
}

function renderStats(stats: LinkStats, link: Link): Node[] {
  const heights = barHeights(stats.hits_by_day);
  const lastIndex = stats.hits_by_day.length - 1;
  const weekTotal = stats.hits_by_day.reduce((sum, d) => sum + d.hits, 0);

  const bars = h(
    "ol",
    { class: "bars" },
    stats.hits_by_day.map((day, i) => {
      const label = formatDay(day.date);
      return h(
        "li",
        {
          class: i === lastIndex ? "bar bar-today" : "bar",
          style: `--h: ${heights[i] ?? 0}%`,
          "data-hits": day.hits,
        },
        h("span", { class: "bar-value" }, formatCount(day.hits)),
        h("span", { class: "bar-fill", "aria-hidden": "true" }),
        h(
          "span",
          { class: "bar-day" },
          h("span", { class: "bar-weekday" }, i === lastIndex ? "Today" : label.weekday),
          h("span", { class: "bar-date" }, label.day),
        ),
      );
    }),
  );

  return [
    h("h1", { id: "view-title", class: "slug-title" }, stats.slug),
    h(
      "p",
      { class: "stats-target" },
      h("a", { href: link.short_url, target: "_blank", rel: "noopener" }, link.short_url),
      " goes to ",
      h("span", { class: "target-url" }, link.url),
    ),
    h(
      "dl",
      { class: "totals" },
      h("div", {}, h("dt", {}, "Hits in total"), h("dd", { class: "total-hits" }, formatCount(stats.hits))),
      h("div", {}, h("dt", {}, "Last hit"), h("dd", { class: "last-hit" }, formatDateTime(stats.last_hit_at))),
    ),
    h(
      "figure",
      { class: "week" },
      h(
        "figcaption",
        {},
        `Last 7 days (UTC): ${formatCount(weekTotal)} ${weekTotal === 1 ? "hit" : "hits"}`,
      ),
      bars,
    ),
    h("p", { class: "back" }, h("a", { href: listHref() }, "Back to all links")),
  ];
}
