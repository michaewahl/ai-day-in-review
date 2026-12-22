// Reads the AI usage logs on this computer and writes out/data.json.
// Read-only on every source. out/ is git-ignored because it holds prompt text.
//
//   node collect.mjs                       since the last weekday report time
//   node collect.mjs --since 2026-12-21T00:00 --until 2026-12-22T09:00   (in your time zone)
//   --quiet                                don't print the data
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readLimits } from "./limits.mjs";
import { coworkFolders, load } from "./local.mjs";
import { readSettings } from "./settings.mjs";

const HOME = os.homedir();
const OUT = path.join(import.meta.dirname, "out");
const settings = readSettings();
const TZ = settings.timeZone;
const TREND_DAYS = 14;
const DAY = 86_400_000;
const SCHEDULED = /^\[(T3 Code: scheduled task|daily-ai-overview)/; // sent by T3 on a schedule, not typed by the user

// workName marks a folder, repo or email as work.
const isWork = (text) => settings.workName !== "" && (text ?? "").toLowerCase().includes(settings.workName);

// ---------- time ----------
const parts = (ms) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" })
      .formatToParts(ms)
      .map((p) => [p.type, p.value]),
  );
const dayOf = (ms) => { const p = parts(ms); return `${p.year}-${p.month}-${p.day}`; };
function fromLocal(text) {
  const [date, time = "00:00"] = text.split("T");
  const wanted = Date.parse(`${date}T${time}:00Z`);
  let guess = wanted + 5 * 3_600_000;
  for (let i = 0; i < 2; i++) {
    const p = parts(guess);
    guess += wanted - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  }
  return guess;
}
function previousReport(now) {
  for (let back = 0; back < 8; back++) {
    const t = fromLocal(`${dayOf(now - back * DAY)}T${settings.reportTime}`);
    const weekend = ["Sat", "Sun"].includes(parts(t).weekday);
    if (!weekend && t < now - 3_600_000) return t; // an hour of slack, so a late run still covers its own day
  }
}
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const until = arg("--until") ? fromLocal(arg("--until")) : Date.now();
const since = arg("--since") ? fromLocal(arg("--since")) : previousReport(until);
const trendStart = Math.min(since, fromLocal(`${dayOf(until - (TREND_DAYS - 1) * DAY)}T00:00`));

// ---------- helpers ----------
const prompts = [];
const replies = new Map();
const warnings = [];
const seen = new Set();
const inRange = (ms) => ms >= trendStart && ms < until;

function walk(dir, match, found = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return found; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, match, found);
    else if (match(entry.name) && fs.statSync(full).mtimeMs >= trendStart) found.push(full);
  }
  return found;
}
function* jsonl(file) {
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    try { yield JSON.parse(line); } catch { /* a line still being written */ }
  }
}
const textOf = (content) =>
  typeof content === "string" ? content : (content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
const clean = (text) =>
  text.replace(/<(ide_[a-z_]+|browser_instruction|system-reminder)>[\s\S]*?<\/\1>/g, "").trim();
function addPrompt(p) {
  const text = clean(p.text);
  if (!inRange(p.ts) || !text || text === "Tool loaded." || text.startsWith("[Request interrupted") || SCHEDULED.test(text)) return;
  const key = `${p.session}|${Math.round(p.ts / 60_000)}|${text.slice(0, 200)}`;
  if (seen.has(p.id) || seen.has(key)) return;
  seen.add(p.id).add(key);
  prompts.push({ ...p, text: text.slice(0, 400) });
}

const slashes = (folder) => (folder ?? "").replaceAll("\\", "/"); // Windows folders use backslashes
const owners = new Map();
function ownerOf(cwd) {
  if (!owners.has(cwd)) {
    let owner = isWork(cwd) ? "work" : "unknown";
    try {
      const url = execFileSync("git", ["-C", cwd, "remote", "get-url", "origin"], { stdio: ["ignore", "pipe", "ignore"] }).toString();
      if (settings.githubUser && url.toLowerCase().split(/[/:]/).includes(settings.githubUser)) owner = "personal";
      else if (isWork(url)) owner = "work";
    } catch { /* not a repository, or no remote */ }
    owners.set(cwd, owner);
  }
  return owners.get(cwd);
}
const projectOf = (cwd) => {
  if (/\/\.t3\/scratch\//.test(cwd)) return "No project (T3 chat)";
  if (/scratchpad/.test(cwd)) return "scratchpad";
  return path.basename(cwd.replace(/\/\.claude(\/worktrees\/.*)?$/, "")).trim() || cwd;
};

// ---------- Claude Code (work and personal logins, any editor) ----------
const APPS = { "claude-vscode": "VS Code", "t3-code": "T3 Code", cli: "Terminal", "claude-desktop": "Claude desktop" };
function claudeCode(root, account) {
  for (const file of walk(path.join(HOME, root, "projects"), (n) => n.endsWith(".jsonl"))) {
    const rows = [...jsonl(file)];
    const cwd = slashes(rows.find((r) => r.cwd)?.cwd);
    const test = /\/(claude-\d+|temp\/claude)\/.+\/scratchpad(\/|$)/i.test(cwd); // Claude testing something in its own temp folder, not the user typing
    const title = rows.findLast((r) => r.customTitle || r.aiTitle);
    const base = { tool: "claude", account, project: projectOf(cwd), owner: ownerOf(cwd), title: title?.customTitle ?? title?.aiTitle ?? "" };
    for (const r of rows) {
      const ts = Date.parse(r.timestamp ?? "");
      if (!inRange(ts)) continue;
      const at = { ...base, ts, session: r.sessionId, app: APPS[r.entrypoint] ?? r.entrypoint ?? "Claude Code" };
      const human = (kind) => kind === "human" || (!kind && r.entrypoint === "t3-code");
      if (r.type === "assistant" && r.message?.model !== "<synthetic>") {
        const old = replies.get(r.message.id);
        const out = r.message.usage?.output_tokens ?? 0;
        if (!old || out > old.out) replies.set(r.message.id, { ...at, model: r.message.model, out, helper: test || Boolean(r.isSidechain) });
      } else if (test) {
        continue;
      } else if (r.type === "user" && !r.isMeta && !r.isSidechain && !r.isCompactSummary && ["sdk", "typed", "suggestion_accepted"].includes(r.promptSource) && human(r.origin?.kind)) {
        addPrompt({ ...at, id: r.uuid, text: textOf(r.message.content) });
      } else if (r.type === "attachment" && r.attachment?.type === "queued_command" && r.attachment.commandMode === "prompt" && !r.isSidechain && human(r.attachment.origin?.kind)) {
        addPrompt({ ...at, id: r.attachment.source_uuid ?? r.uuid, text: textOf(r.attachment.prompt) }); // typed while Claude was working
      }
    }
  }
}

// ---------- Claude Cowork ----------
function cowork() {
  for (const file of coworkFolders().flatMap((folder) => walk(folder, (n) => n === "audit.jsonl"))) {
    try {
      const meta = JSON.parse(fs.readFileSync(`${path.dirname(file)}.json`, "utf8"));
      const account = isWork(meta.emailAddress) ? "work" : "personal";
      let ts = meta.createdAt;
      for (const r of jsonl(file)) {
        ts = Date.parse(r._audit_timestamp ?? r.timestamp ?? "") || ts;
        const at = { tool: "claude", account, app: "Cowork", project: "Cowork", owner: "unknown", title: meta.title, session: meta.sessionId, ts };
        if (r.type === "user" && !r.parent_tool_use_id) addPrompt({ ...at, id: r.uuid, text: textOf(r.message.content) });
        if (r.type === "assistant" && inRange(ts)) replies.set(r.message.id, { ...at, model: r.message.model, out: r.message.usage?.output_tokens ?? 0, helper: Boolean(r.parent_tool_use_id) });
      }
    } catch (error) { warnings.push(`Cowork session skipped: ${error.message}`); }
  }
}

// ---------- ChatGPT: Codex, from T3 Code or its own CLI ----------
function codex() {
  const titles = new Map();
  try { for (const r of jsonl(path.join(HOME, ".codex/session_index.jsonl"))) titles.set(r.id, r.thread_name); } catch { /* none yet */ }
  for (const file of walk(path.join(HOME, ".codex/sessions"), (n) => n.endsWith(".jsonl"))) {
    let at = { tool: "chatgpt", account: settings.chatgpt, app: "Codex", owner: "unknown" };
    let model = "unknown";
    for (const r of jsonl(file)) {
      const ts = Date.parse(r.timestamp);
      const p = r.payload ?? {};
      if (r.type === "session_meta") at = { ...at, session: p.id, project: projectOf(slashes(p.cwd)), owner: ownerOf(slashes(p.cwd)), title: titles.get(p.id) ?? "" };
      if (r.type === "event_msg" && p.type === "thread_settings_applied") model = p.thread_settings.model;
      if (r.type === "event_msg" && p.type === "item_completed" && p.item.type === "UserMessage") addPrompt({ ...at, ts, id: p.item.id, text: textOf(p.item.content) });
      if (r.type === "event_msg" && p.type === "token_count" && p.info?.last_token_usage && inRange(ts)) replies.set(`${p.info.total_token_usage.total_tokens}|${at.session}`, { ...at, ts, model, out: p.info.last_token_usage.output_tokens });
    }
  }
}

// ---------- Gemini: Antigravity runs inside T3 Code ----------
function gemini() {
  const db = new DatabaseSync(path.join(HOME, ".t3/userdata/statev2.sqlite"), { readOnly: true });
  const rows = db.prepare(`select m.message_id id, m.thread_id session, m.created_at at, m.payload_json message, r.payload_json run, t.title, p.title project, p.workspace_root cwd
    from orchestration_v2_projection_messages m
    join orchestration_v2_projection_runs r on r.run_id = m.run_id
    join orchestration_v2_projection_threads t on t.thread_id = m.thread_id
    left join projection_projects p on p.project_id = t.project_id
    where m.role = 'user' and (r.provider = 'antigravity' or r.provider_instance_id = 'antigravity')`).all();
  for (const r of rows) {
    const at = { tool: "gemini", account: settings.gemini, app: "T3 Code", project: r.project ?? "No project", owner: ownerOf(slashes(r.cwd)), title: r.title, session: r.session, ts: Date.parse(r.at) };
    const message = JSON.parse(r.message);
    const helper = message.createdBy === "agent"; // sent by another AI in T3 Code, not typed by the user
    if (!helper) addPrompt({ ...at, id: r.id, text: message.text ?? "" });
    if (inRange(at.ts)) replies.set(`gemini|${r.id}`, { ...at, model: JSON.parse(r.run).modelSelection?.model ?? "unknown", out: 0, helper });
  }
  db.close();
  for (const dir of ["antigravity", "antigravity-ide"]) {
    const files = walk(path.join(HOME, ".gemini", dir, "conversations"), () => true);
    if (files.length) warnings.push(`${files.length} ${dir} conversation file(s) changed since ${dayOf(trendStart)}; their prompts are not counted.`);
  }
}

const sources = Object.entries(settings.claude).map(([folder, account]) => [`Claude ${account}`, () => {
  if (!fs.existsSync(path.join(HOME, folder, "projects"))) throw new Error(`~/${folder}/projects is missing`); // never a silent zero
  claudeCode(folder, account);
}]);
if (settings.cowork) sources.push(["Cowork", cowork]);
if (settings.chatgpt) sources.push(["Codex", codex]);
if (settings.gemini) sources.push(["Gemini", gemini]);
for (const [name, read] of sources) {
  try { read(); } catch (error) { warnings.push(`${name} could not be read: ${error.message}`); }
}

const plan = readLimits(Date.now(), settings); // always the current limits, even when --until is in the past
warnings.push(...plan.warnings);

// ---------- summarize ----------
const seriesOf = (r) => (r.tool === "claude" ? `claude-${r.account}` : r.tool);
const SERIES = ["claude-work", "claude-personal", "chatgpt", "gemini"]
  .filter((s) => settings[s] || Object.values(settings.claude).some((k) => s === `claude-${k}`) || prompts.some((p) => seriesOf(p) === s));
const daily = [];
for (let t = fromLocal(`${dayOf(trendStart)}T12:00`); dayOf(t) <= dayOf(until); t += DAY) {
  const day = dayOf(t);
  const mine = prompts.filter((p) => dayOf(p.ts) === day);
  daily.push({ day, ...Object.fromEntries(SERIES.map((s) => [s, mine.filter((p) => seriesOf(p) === s).length])) });
}
const groups = new Map();
const groupFor = (r) => {
  const key = `${seriesOf(r)}|${r.project}`;
  if (!groups.has(key)) groups.set(key, { key, series: seriesOf(r), project: r.project, owner: r.owner, prompts: 0, sessions: new Set(), apps: new Set(), titles: new Set(), models: {}, out: 0, samples: [] });
  return groups.get(key);
};
for (const p of prompts.sort((a, b) => a.ts - b.ts)) {
  if (p.ts < since) continue;
  const g = groupFor(p);
  g.prompts++; g.sessions.add(p.session); g.apps.add(p.app); if (p.title) g.titles.add(p.title);
  // The report may be written by a personal login, so work prompts stay out of it (titles and counts only) unless settings allow them.
  if (settings.includeWorkText || p.owner === "personal" || (p.account !== "work" && p.owner !== "work")) g.samples.push(p.text);
}
for (const r of replies.values()) {
  if (r.ts < since || !groups.has(`${seriesOf(r)}|${r.project}`)) continue;
  const g = groupFor(r);
  g.models[r.model] = (g.models[r.model] ?? 0) + 1; g.out += r.out;
}
// Which model answered each prompt: the first main-thread reply after it in the same session.
const models = new Map();
const modelFor = (r) => {
  const key = `${seriesOf(r)}|${r.model}`;
  if (!models.has(key)) models.set(key, { series: seriesOf(r), model: r.model, prompts: 0, replies: 0 });
  return models.get(key);
};
const bySession = Map.groupBy([...replies.values()].filter((r) => r.ts >= since).sort((a, b) => a.ts - b.ts), (r) => r.session);
for (const r of [...bySession.values()].flat()) modelFor(r).replies++;
let unanswered = 0;
for (const p of prompts) {
  if (p.ts < since) continue;
  const reply = bySession.get(p.session)?.find((r) => !r.helper && r.ts >= p.ts);
  if (reply) modelFor(reply).prompts++; else unanswered++;
}
// What the user told earlier reports: { "<group key>": "reason" }, and the lessons shown so far, oldest first
function remembered(name, empty) {
  try { return load(name, empty); } catch (error) { warnings.push(`${name}.local.json could not be read: ${error.message}`); return empty; }
}
const personalOnWork = prompts.filter((p) => p.tool === "claude" && p.account === "work" && p.owner === "personal");
const data = {
  personalReposOnWorkLogin: { since: dayOf(trendStart), prompts: personalOnWork.length, projects: [...new Set(personalOnWork.map((p) => p.project))] },
  readAt: Date.now(), timeZone: TZ, series: SERIES, accounts: { chatgpt: settings.chatgpt, gemini: settings.gemini }, rules: settings.rules, includeWorkText: settings.includeWorkText,
  savedReasons: remembered("reasons", {}), lessons: remembered("lessons", []),
  since, until, sinceDay: dayOf(since), untilDay: dayOf(until), warnings, daily, unanswered, limits: plan.limits, credits: plan.credits, mix: plan.mix,
  models: [...models.values()].sort((a, b) => b.prompts - a.prompts || b.replies - a.replies),
  groups: [...groups.values()].sort((a, b) => b.prompts - a.prompts).map((g) => ({ ...g, sessions: g.sessions.size, apps: [...g.apps], titles: [...g.titles] })),
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "data.json"), JSON.stringify(data, null, 2));
if (!process.argv.includes("--quiet")) console.log(JSON.stringify({ ...data, groups: data.groups.map((g) => ({ ...g, samples: g.samples.slice(0, 25).map((s) => s.slice(0, 220)) })) }, null, 1));
