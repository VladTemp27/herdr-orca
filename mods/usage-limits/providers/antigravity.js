// Antigravity: the agy CLI's `usage --json` (helpers/antigravity-usage.sh).
// Models are grouped (Gemini, Claude and GPT); each group has a 5-hour and a weekly
// bucket, reported as the fraction remaining.
import { makeWindow, okReport, errorReport, unavailableReport, toEpoch, jsonLines } from "../lib/report.js";

const SOURCE = "agy CLI";
const HOUR = 3600;
const WEEK = 7 * 24 * HOUR;
const WINDOWS = {
  "5h": { short: "5h", long: "5-hour", durationSec: 5 * HOUR },
  weekly: { short: "wk", long: "Weekly", durationSec: WEEK },
};

// "Gemini Models" → "Gemini", "Claude and GPT models" → "Claude/GPT".
const groupName = (name) => String(name ?? "").replace(/\s+models$/i, "").replace(/\s+and\s+/gi, "/").trim();

export function parse(text, now) {
  const msg = jsonLines(text).find((m) => m.command?.name === "usage" || m.status);
  if (!msg) return errorReport(SOURCE, "No reply from the agy CLI", now);
  if (msg.status !== "SUCCESS") return errorReport(SOURCE, String(msg.error ?? msg.response ?? "agy could not read usage"), now);
  const windows = [];
  for (const g of msg.command?.data?.groups ?? []) {
    const group = groupName(g.name);
    // 5-hour before weekly in each group, as Claude and Codex show them.
    const buckets = [...(g.buckets ?? [])].sort((a, b) => (WINDOWS[a?.window]?.durationSec ?? Infinity) - (WINDOWS[b?.window]?.durationSec ?? Infinity));
    for (const b of buckets) {
      if (b?.remaining_fraction == null) continue;
      const w = WINDOWS[b.window] ?? { short: b.window ?? b.name, long: b.name ?? b.window, durationSec: null };
      windows.push(makeWindow({
        id: b.id ?? `${group}:${b.window}`,
        short: group ? `${group} ${w.short}` : w.short,
        long: group ? `${group} · ${w.long}` : w.long,
        percent: (1 - Number(b.remaining_fraction)) * 100,
        resetsAt: toEpoch(b.reset_time),
        durationSec: w.durationSec,
      }));
    }
  }
  if (windows.length === 0) return unavailableReport(SOURCE, "No quota groups", now);
  return okReport(SOURCE, now, windows);
}

export default {
  id: "antigravity",
  name: "Antigravity",
  icon: "icons/antigravity.svg",
  helper: "helpers/antigravity-usage.sh",
  parse,
};
