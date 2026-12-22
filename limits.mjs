// Reads how much of each plan's limits is used, and any paid credits spent. Read-only.
// Claude Code keeps the last limits it fetched for each login; Codex writes them into its session logs.
// Neither format is documented, so a source that can't be read becomes a warning, never a zero.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = os.homedir();
const WARN_AT = 75; // percent of a limit; the same level Claude warns at
const NAMES = { session: "5-hour limit", weekly_all: "Weekly, all models" };

export function readLimits(now, settings) {
  const limits = [];
  const credits = [];
  const mix = []; // where each Claude login's weekly use went: Claude Code, chats, Cowork
  const warnings = [];

  const add = (series, name, percent, resets, asOf) => {
    if (typeof percent !== "number") throw new Error(`no percentage for ${name}`);
    const status = resets <= now ? "reset" : percent >= 100 ? "over" : percent >= WARN_AT ? "near" : "ok";
    limits.push({ series, name, percent, resets, asOf, status });
  };

  function claude(file, series) {
    const saved = JSON.parse(fs.readFileSync(path.join(HOME, file), "utf8")).cachedUsageUtilization;
    if (!saved?.utilization?.limits) throw new Error("none saved");
    for (const l of saved.utilization.limits) {
      const name = NAMES[l.kind] ?? `Weekly, ${l.scope?.model?.display_name ?? l.kind}`;
      add(series, name, l.percent_precise ?? l.percent, Date.parse(l.resets_at), saved.fetchedAtMs);
    }
    const parts = (saved.utilization.seven_day_breakdown?.rows ?? []).filter((r) => r.percent > 0).map((r) => ({ name: r.display_name, percent: r.percent }));
    if (parts.length) mix.push({ series, asOf: saved.fetchedAtMs, parts });
    const spend = saved.utilization.spend;
    const money = (m) => (m ? m.amount_minor / 10 ** m.exponent : null);
    if (spend) credits.push({ series, enabled: spend.enabled, used: money(spend.used), cap: money(spend.limit) });
  }

  function codex() {
    const root = path.join(HOME, ".codex/sessions");
    let last;
    for (const file of fs.readdirSync(root, { recursive: true })) {
      if (!file.endsWith(".jsonl")) continue;
      for (const line of fs.readFileSync(path.join(root, file), "utf8").split("\n")) {
        if (!line.includes('"rate_limits"')) continue;
        try {
          const r = JSON.parse(line);
          if (r.payload?.rate_limits && (!last || r.timestamp > last.timestamp)) last = r;
        } catch { /* a line still being written */ }
      }
    }
    if (!last) throw new Error("none saved");
    const { primary, secondary, credits: bought } = last.payload.rate_limits;
    for (const w of [primary, secondary]) {
      if (!w) continue;
      const name = w.window_minutes >= 10_080 ? "Weekly, Astra and Sol" : `${w.window_minutes / 60}-hour, Astra and Sol`;
      add("chatgpt", name, w.used_percent, w.resets_at * 1000, Date.parse(last.timestamp));
    }
    if (bought) credits.push({ series: "chatgpt", enabled: Boolean(bought.has_credits), balance: Number(bought.balance) });
  }

  const sources = Object.entries(settings.claude).map(([folder, account]) => // the default login keeps its file beside its folder
    [`Claude ${account}`, () => claude(folder === ".claude" ? ".claude.json" : `${folder}/.claude.json`, `claude-${account}`)]);
  if (settings.chatgpt) sources.push(["ChatGPT", codex]);
  for (const [name, read] of sources) {
    try { read(); } catch (error) { warnings.push(`${name} plan limits could not be read: ${error.code === "ENOENT" ? "none saved yet" : error.message}.`); }
  }
  return { limits, credits, mix, warnings };
}
