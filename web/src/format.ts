// Formatting of API values for display. All times are shown in UTC, like the API sends them.

import type { DayHits } from "./api.js";

const dateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const dateOnly = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  year: "numeric",
  month: "short",
  day: "numeric",
});

const weekday = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" });
const dayOfMonth = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

const count = new Intl.NumberFormat("en-GB");

/** `2026-01-01T01:09:00.000Z` -> `1 Jan 2026, 01:09 UTC`; `null` -> `Never`. */
export function formatDateTime(iso: string | null): string {
  if (iso === null) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${dateTime.format(date)} UTC`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateOnly.format(date);
}

/** A `hits_by_day` date (`2026-12-01`) as two lines: weekday and day. */
export function formatDay(date: string): { weekday: string; day: string } {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return { weekday: "", day: date };
  return { weekday: weekday.format(parsed), day: dayOfMonth.format(parsed) };
}

export function formatCount(n: number): string {
  return count.format(n);
}

/** Bar heights in percent of the busiest day; all zero when there were no hits. */
export function barHeights(days: DayHits[]): number[] {
  const max = Math.max(0, ...days.map((d) => d.hits));
  return days.map((d) => (max === 0 ? 0 : Math.round((d.hits / max) * 100)));
}
