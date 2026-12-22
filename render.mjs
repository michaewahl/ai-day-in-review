// Turns out/data.json plus out/notes.json into out/report.html.
// The idea: one lesson a day, taken from the reader's own prompts. Everything else is short supporting facts.
//   node render.mjs           the full report. On Fridays it also sums up the week (--week does that on any day).
//   node render.mjs --share   out/report-share.html: the lesson in general terms, counts and models. No prompt text, project names or plan limits.
//   --data, --notes, --out <path>   other files, for testing
// notes.json is optional, and used only when it is newer than data.json:
// { "headline": "one short sentence",
//   "lesson": {                                        optional: the one thing to learn from this period
//     "title": "the lesson in a few words, general enough to share",
//     "quotes": ["..."],                               1 to 3 of the reader's own prompts, word for word. Each must appear in a group's samples, or the build stops.
//     "better": ["text", { "text": "...", "label": "what this part adds" }],   one stronger message. Labeled parts are underlined and explained.
//     "why": "one or two sentences, general, no private detail",
//     "try": "one sentence: what to do next time" },
//   "followUp": { "seen": true | false, "text": "one sentence", "quote": "..." },   optional: did the last lesson show up? Shown only when data.lessons has one from an earlier day.
//   "why": { "<group key>": { "title": "...", "did": "one sentence", "why": "one sentence", "basis": "You said" | "Your rule" | "Inferred" } },
//   "watch": [{ "title": "...", "text": "..." }],     at most one
//   "week": "one sentence on the week's pattern" }    optional: Fridays only
// Each lesson shown is saved to lessons.local.json, and comes back the next day as data.lessons.
import fs from "node:fs";
import path from "node:path";
import { load, save } from "./local.mjs";

const OUT = path.join(import.meta.dirname, "out");
const SHARE = process.argv.includes("--share");
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : path.join(OUT, fallback); };
const dataFile = arg("--data", "data.json");
const notesFile = arg("--notes", "notes.json");
const data = JSON.parse(fs.readFileSync(dataFile, "utf8"));
const fresh = fs.existsSync(notesFile) && (process.argv.includes("--notes") || fs.statSync(notesFile).mtimeMs >= fs.statSync(dataFile).mtimeMs);
const written = fresh ? JSON.parse(fs.readFileSync(notesFile, "utf8")) : {};
if (!fresh) console.log("No notes file newer than the data, so the page has no lesson or written summary.");
const missing = fresh ? data.groups.filter((g) => !written.why?.[g.key]) : [];
if (missing.length) throw new Error(`The notes have no entry for: ${missing.map((g) => g.key).join(", ")}`);
// A quote is shown as the reader's own words, so it must be in the data. Work prompts are never in the data, so they can't pass.
const squash = (s) => String(s).replace(/\s+/g, " ").trim();
const samples = data.groups.flatMap((g) => g.samples ?? []).map(squash);
for (const q of [...(written.lesson?.quotes ?? []), written.followUp?.quote].filter(Boolean)) {
  if (!samples.some((s) => s.includes(squash(q)))) throw new Error(`This quote is not in data.json, so it can't be shown: "${q}"`);
}
// The share page keeps only the general part of the lesson.
const notes = SHARE ? { lesson: written.lesson && { title: written.lesson.title, why: written.lesson.why, try: written.lesson.try } } : written;

const SERIES = [
  ["claude-work", "Claude, work"],
  ["claude-personal", "Claude, personal"],
  ["chatgpt", "ChatGPT"],
  ["gemini", "Gemini"],
].filter(([s]) => data.series.includes(s));
const PROSE = { "claude-work": "work Claude", "claude-personal": "personal Claude", chatgpt: "ChatGPT", gemini: "Gemini" };
const NAME = Object.fromEntries(SERIES);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (ms, extra) => new Intl.DateTimeFormat("en-US", { timeZone: data.timeZone, ...extra }).format(ms);
const onDay = (day, extra) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...extra }).format(Date.parse(day));
const DAYTIME = { weekday: "short", hour: "numeric", minute: "2-digit" };
const DATE = { weekday: "short", month: "short", day: "numeric" };
const stamp = (ms) => when(ms, { ...DATE, hour: "numeric", minute: "2-digit" });
const n = (value, word) => `${value} ${word}${value === 1 ? "" : "s"}`;
const cap = (word) => word[0].toUpperCase() + word.slice(1);
const list = (items, type = "conjunction") => new Intl.ListFormat("en-US", { type }).format(items);
const dot = (s) => `<i class="dot ${s}"></i>`;
// claude-opus-5-6 -> Opus 5.6, gpt-6.2-sol -> Sol, gemini-4-hydrogen -> Hydrogen
const model = (id) => {
  const claude = id.match(/^claude-([a-z]+)-(\d+)-(\d{1,2})(?!\d)/);
  if (claude) return `${cap(claude[1])} ${claude[2]}.${claude[3]}`;
  const other = id.match(/^(?:gpt|gemini)-(?:[\d.]+-)?([a-z]+)$/);
  return other ? cap(other[1]) : id;
};

// ---------- the lesson: your words, a stronger version, and what to do next time ----------
const total = (s) => data.groups.filter((g) => g.series === s).reduce((sum, g) => sum + g.prompts, 0);
const prompts = SERIES.reduce((sum, [s]) => sum + total(s), 0);
const lessons = data.lessons ?? [];
const kept = lessons.filter((l) => l.kept);
const L = notes.lesson;
let lessonBox = "";
if (L) {
  const adds = (L.better ?? []).filter((p) => p.label);
  const better = (L.better ?? []).map((p) => (p.label ? `<mark>${esc(p.text)}</mark><sup>${adds.indexOf(p) + 1}</sup>` : esc(p.text ?? p))).join("");
  const quotes = (L.quotes ?? []).map((q) => `<div class="bub">${esc(q)}</div>`).join("");
  const pair = quotes && better ? `<div class="ba"><div><div class="tag">You sent${L.quotes.length > 1 ? `, in ${n(L.quotes.length, "message")}` : ""}</div>${quotes}</div>
<div><div class="tag">One message that does more</div><div class="bub best">${better}</div>${adds.length ? `<ol class="adds">${adds.map((p) => `<li>${esc(p.label)}</li>`).join("")}</ol>` : ""}</div></div>` : "";
  lessonBox = `<section class="lesson"><div class="tag">${SHARE ? "A lesson from this day" : `Today's lesson${quotes ? ", from your own prompts" : ""}`}</div><h2>${esc(L.title)}</h2>${pair}
${L.why ? `<p${pair ? ` class="after"` : ""}>${esc(L.why)}</p>` : ""}${L.try ? `<p><strong>Next time.</strong> ${esc(L.try)}</p>` : ""}
${SHARE ? "" : `<p class="muted reply">Reply <b>keep</b> to save this to your playbook, <b>another</b> for a different lesson, or tell me what I got wrong.</p>`}</section>`;
} else if (kept.length && !SHARE) {
  // No new lesson, as on a quiet day: bring one back from the playbook. The pick changes each day.
  const again = kept[Math.floor(Date.parse(data.untilDay) / 86_400_000) % kept.length];
  lessonBox = `<section class="lesson"><div class="tag">From your playbook, kept ${onDay(again.day, DATE)}</div><h2>${esc(again.title)}</h2>${again.try ? `<p><strong>Next time.</strong> ${esc(again.try)}</p>` : ""}</section>`;
}
// The lesson before this one, and whether it showed up since.
const earlier = lessons.findLast((l) => l.day < data.untilDay);
const F = notes.followUp;
const followUp = F && earlier && !SHARE ? `<p class="follow"><span class="tag">Last lesson, ${onDay(earlier.day, { weekday: "long" })}</span><strong>${esc(earlier.title)}</strong> <span class="basis">${F.seen ? "Seen today" : "Not seen today"}</span><br>${esc(F.text ?? "")}${F.quote ? ` <q>${esc(F.quote)}</q>` : ""}</p>` : "";
const playbook = kept.length && !SHARE ? `<details><summary>Your playbook, ${n(kept.length, "lesson")} kept</summary><ul>${kept.toReversed().map((l) => `<li><strong>${esc(l.title)}</strong>${l.try ? ` ${esc(l.try)}` : ""} <span class="muted">${onDay(l.day, { month: "short", day: "numeric" })}</span></li>`).join("")}</ul></details>` : "";

// ---------- which AI answered: one bar, one block per model ----------
const answered = SERIES.flatMap(([s]) => data.models.filter((m) => m.series === s && m.prompts));
const share = answered.reduce((sum, m) => sum + m.prompts, 0);
const blocks = answered.map((m) => {
  const short = model(m.model).split(" ")[0];
  const fits = (m.prompts / share) * 330 >= short.length * 7 + 12; // 330px is the bar on a phone
  return `<b class="${m.series}" style="flex:${m.prompts} 0 0" data-tip="${esc(`${model(m.model)}\n${n(m.prompts, "prompt")}, ${Math.round((m.prompts * 100) / share)}%`)}" tabindex="0">${fits ? short : ""}</b>`;
}).join("");
const used = SERIES.filter(([s]) => total(s)).map(([s, label]) => {
  const models = answered.filter((m) => m.series === s).map((m) => `<span class="n">${m.prompts}</span> ${esc(model(m.model))}`).join(", ");
  return `<div class="who">${dot(s)}<strong>${label}</strong><span class="sum">${total(s)}</span><span class="muted">${models}</span></div>`;
}).join("");
const idle = SERIES.filter(([s]) => !total(s)).map(([s]) => PROSE[s]);
const background = data.models.filter((m) => !m.prompts).map((m) => model(m.model));
const quiet = [
  idle.length ? `Nothing sent to ${list(idle, "disjunction")}.` : "",
  background.length ? `${list(background)} only ran in the background.` : "",
  data.unanswered ? `${n(data.unanswered, "prompt")} had no reply yet.` : "",
].filter(Boolean).join(" ");
const lead = SERIES.map(([s]) => s).sort((a, b) => total(b) - total(a))[0];
const headline = notes.headline ?? (prompts ? `${n(prompts, "prompt")}, ${total(lead) === prompts ? "all" : total(lead) > prompts / 2 ? "mostly" : "most often"} to ${PROSE[lead]}.` : "No prompts logged.");
const rules = data.rules.length && !SHARE ? `<details><summary>Your rules for choosing</summary><ul>${data.rules.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></details>` : "";

// ---------- where it went, and why that AI ----------
const article = (g) => {
  const note = notes.why?.[g.key] ?? {};
  const guess = note.basis === "Inferred";
  return `<article><div class="head"><h3>${esc(note.title ?? g.project)}</h3><span class="n">${dot(g.series)}${NAME[g.series]} · ${n(g.prompts, "prompt")}</span></div>${note.did || note.why ? `<p>${esc(note.did ?? "")}${note.why ? ` <span class="why"><strong>Why ${NAME[g.series].split(",")[0]}?</strong> ${esc(note.why)} <span class="basis">${guess ? "My guess. Reply to correct it" : esc(note.basis)}</span></span>` : ""}</p>` : ""}</article>`;
};
const small = (g) => data.groups.length > 2 && g.prompts < prompts * 0.05;
const minor = data.groups.filter(small);
const work = SHARE ? "" : data.groups.filter((g) => !small(g)).map(article).join("")
  + (minor.length ? `<details class="rest"><summary>${n(minor.length, "smaller project")}, ${n(minor.reduce((t, g) => t + g.prompts, 0), "prompt")}</summary>${minor.map(article).join("")}</details>` : "")
  + `<details><summary>Show project details</summary><div class="scroll"><table><thead><tr><th>Project</th><th class="l">Login</th><th class="l">App</th><th>Sessions</th><th>Prompts</th><th class="l">Models</th></tr></thead><tbody>${data.groups.map((g) => `<tr><td>${esc(g.project)}</td><td class="l">${NAME[g.series]}</td><td class="l">${esc(g.apps.join(", "))}</td><td>${g.sessions}</td><td>${g.prompts}</td><td class="l">${esc(Object.entries(g.models).sort((a, b) => b[1] - a[1]).map(([m]) => model(m)).join(", "))}</td></tr>`).join("")}</tbody></table></div></details>`;
const watch = (notes.watch ?? []).map((w) => `<p class="watch"><span class="tag">Worth a look</span><strong>${esc(w.title)}</strong><br>${esc(w.text)}</p>`).join("");

// ---------- the last 14 days, as a small strip ----------
const H = 72;
const sum = (d) => SERIES.reduce((t, [s]) => t + d[s], 0);
const before = data.daily.filter((d) => d.day < data.sinceDay && sum(d)).map(sum).sort((a, b) => a - b);
const mid = before.length >> 1;
const typical = before.length >= 5 ? Math.round(before.length % 2 ? before[mid] : (before[mid - 1] + before[mid]) / 2) : null;
const today = data.daily.at(-1);
const pace = typical === null ? "Prompts you typed each day." : `A typical active day is about ${n(typical, "prompt")}. Today is at ${sum(today)} so far.`;
// Fridays: the last 7 days against the 7 before
const weekly = process.argv.includes("--week") || when(data.until, { weekday: "short" }) === "Fri";
const add = (days, pick) => days.reduce((t, d) => t + pick(d), 0);
const [last, prior] = [data.daily.slice(-7), data.daily.slice(-14, -7)];
const [now, then] = [add(last, sum), add(prior, sum)];
const best = last.reduce((a, b) => (sum(b) > sum(a) ? b : a));
const weekSplit = SERIES.map(([s]) => [add(last, (d) => d[s]), s]).filter(([v]) => v).map(([v, s]) => `${Math.round((v * 100) / now)}% ${PROSE[s]}`);
const week = !weekly || !now ? "" : `${n(now, "prompt")} in 7 days${prior.length === 7 && then ? `, ${now === then ? "the same as" : `${now > then ? "up" : "down"} from ${then}`} the week before` : ""}: ${list(weekSplit)}. ${onDay(best.day, { weekday: "long" })} was the busiest, with ${sum(best)}.${notes.week ? ` ${esc(notes.week)}` : ""}`;
const max = Math.max(1, typical ?? 0, ...data.daily.map(sum));
const peak = data.daily.reduce((a, b) => (sum(b) > sum(a) ? b : a));
const cols = data.daily.map((d) => {
  const lines = SERIES.filter(([s]) => d[s]).map(([s, l]) => `${l}: ${d[s]}`);
  const tip = [onDay(d.day, { weekday: "long", month: "short", day: "numeric" }), ...(lines.length ? lines : ["No prompts"])].join("\n");
  const bars = SERIES.filter(([s]) => d[s]).map(([s]) => `<b class="${s}" style="height:${Math.max(2, (d[s] * H) / max)}px"></b>`).reverse().join("");
  const label = (d === peak || d === today) && sum(d) ? `<em>${sum(d)}</em>` : "";
  return `<div class="col${d === today ? " now" : ""}" tabindex="0" data-tip="${esc(tip)}"><div class="stack">${label}${bars}</div><div class="day">${onDay(d.day, { weekday: "narrow" })}<br>${onDay(d.day, { day: "numeric" })}</div></div>`;
}).join("");
const inChart = SERIES.filter(([s]) => data.daily.some((d) => d[s]));
const table = `<details><summary>Show the numbers</summary><div class="scroll"><table><thead><tr><th>Day</th>${SERIES.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>${data.daily.map((d) => `<tr><td>${onDay(d.day, DATE)}</td>${SERIES.map(([s]) => `<td>${d[s]}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;

// ---------- plan limits: one line per login, the rest on request ----------
const pct = (value) => (value > 0 && value < 1 ? "<1%" : `${value < 100 ? Math.min(99, Math.round(value)) : Math.round(value)}%`); // never shows 100% early
const creditOf = (s) => data.credits.find((c) => c.series === s);
const live = data.limits.filter((l) => l.status !== "reset");
const highest = Math.max(0, ...live.map((l) => l.percent));
const spent = data.credits.filter((c) => c.used > 0);
const hot = live.filter((l) => l.status !== "ok");
const stale = (l) => (data.readAt - l.asOf > 3_600_000 ? `, read ${when(l.asOf, DAYTIME)}` : "");
const plans = SERIES.map(([s, label]) => {
  const l = live.filter((x) => x.series === s).sort((a, b) => b.percent - a.percent)[0];
  if (!l) return "";
  return `<div class="plan"><span>${dot(s)}${label}</span><span class="meter"><b class="${l.status === "ok" ? s : "hot"}" style="width:${Math.min(100, l.percent)}%"></b></span><strong class="n">${pct(l.percent)}</strong><span class="muted">${esc(l.name)}, resets ${when(l.resets, DAYTIME)}${stale(l)}</span></div>`;
}).join("");
const noFiveHour = ["claude-work", "claude-personal"].filter((s) => data.limits.some((l) => l.series === s) && !data.limits.some((l) => l.series === s && l.name.startsWith("5-hour")));
const mix = data.mix.map((m) => `${NAME[m.series]}: ${m.parts.map((p) => `${p.percent}% ${esc(p.name)}`).join(", ")}.`).join(" ");
const everyLimit = `<details><summary>Show every limit</summary><div class="scroll"><table><thead><tr><th>Login</th><th class="l">Limit</th><th>Used</th><th class="l">Resets</th></tr></thead><tbody>${data.limits.map((l) => `<tr><td>${NAME[l.series]}</td><td class="l">${esc(l.name)}</td><td>${l.status === "reset" ? "Reset" : pct(l.percent)}</td><td class="l">${l.status === "reset" ? `Was ${pct(l.percent)}, ${stamp(l.asOf)}` : stamp(l.resets)}</td></tr>`).join("")}</tbody></table></div>
${mix ? `<p class="muted">Where this week's Claude use went. ${mix}</p>` : ""}<p class="muted">Paid credits: ${data.credits.map((c) => `${NAME[c.series]} ${c.balance !== undefined ? (c.enabled ? `balance ${c.balance}` : "none bought") : c.enabled ? `$${(c.used ?? 0).toFixed(2)} spent${c.cap ? ` of a $${c.cap} cap` : ", no cap"}` : "off"}`).join(" · ")}. ${noFiveHour.map((s) => `The last reading for ${NAME[s]} lists no 5-hour limit. `).join("")}Gemini doesn't save its limits on this Mac.</p></details>`;
const calm = hot.length ? "The highest limit on each login." : `${highest < 50 ? "Plenty left on every plan" : "Every plan is under the 75% warning"}${spent.length ? "." : ", and no paid credits used."}`;

// ---------- urgent limits go above everything ----------
const alerts = SHARE ? "" : [
  ...hot.map((l) => [`${NAME[l.series]}: ${l.name} is at ${pct(l.percent)}`, `${creditOf(l.series)?.enabled ? "Past 100%, paid credits can be used." : "Paid credits are off, so it stops at 100%."} Resets ${stamp(l.resets)}.`]),
  ...spent.map((c) => [`${NAME[c.series]}: $${c.used.toFixed(2)} of paid credits spent`, c.cap ? `The cap is $${c.cap}.` : ""]),
].map(([title, text]) => `<aside class="hotbox"><strong>${esc(title)}</strong><p>${esc(text)}</p></aside>`).join("");

const answeredSection = prompts ? `<section><h2>Which AI answered${SHARE ? "" : ", and why"}</h2><p class="lede">${n(prompts, "prompt")} you typed${SHARE ? ` across ${n(data.groups.length, "project")}` : ""}, by model</p><div class="split" role="group" aria-label="Prompts by model">${blocks}</div>${used}${quiet ? `<p class="muted">${esc(quiet)}</p>` : ""}${watch}${work}</section>` : "";
const daysSection = `<section><h2>${week ? "Your week" : `Your last ${data.daily.length} days`}</h2><p class="lede">${week || pace}</p>
<div class="plot">${cols}${typical ? `<div class="typical" style="bottom:${(typical * H) / max + 34}px"></div>` : ""}</div>
<div class="legend">${inChart.map(([s, l]) => `<span>${dot(s)}${l}</span>`).join("")}${typical ? `<span><i class="dash"></i>Typical day, ${typical}</span>` : ""}</div>${table}</section>`;
const limitsSection = data.limits.length && !SHARE ? `<section><h2>Plan limits</h2><p class="lede">${calm}</p><div class="plans">${plans}</div>${everyLimit}</section>` : "";
const kinds = [["ChatGPT", data.accounts.chatgpt], ["Gemini", data.accounts.gemini]].filter(([, kind]) => kind).map(([name, kind]) => `${name} is a ${kind} login.`).join(" ");
const foot = SHARE
  ? `<p class="muted">Made from logs on one computer. Counts typed prompts only, so it says nothing about the quality or value of the work.</p>`
  : `${playbook}${rules}<details><summary>This page stays on this Mac. What isn't counted?</summary><p class="muted">Counted: Claude Code, Cowork, Codex and Gemini runs in T3 Code. Not counted: chats on claude.ai, chatgpt.com and gemini.google.com, phone apps, and prompts typed in the Antigravity app. Plan limits do cover everything each login did, chats included. Work or personal means the login used. ${data.includeWorkText ? "" : "Prompt text from work logins and work folders is left out, unless it was in one of your personal repos. "}${kinds}</p></details>${data.warnings.map((w) => `<p class="muted">${esc(w)}</p>`).join("")}`;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AI usage</title><script>if(!getComputedStyle(document.documentElement).getPropertyValue("--foreground"))document.documentElement.classList.add("solo")</script><style>
/* T3 Code supplies the theme. Opened anywhere else, the page uses the second value in each var() and the .solo rules. */
:root{--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--ink:var(--foreground,#1c1c1a);--soft:var(--muted-foreground,#6b6b66);--line:var(--border,#e4e4df);--bad:var(--destructive,#c9302c);--pop:var(--popover,#fff);--paper:var(--card,#fff);--r:var(--radius,10px)}
@media (prefers-color-scheme:dark){:root{--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--ink:var(--foreground,#ededea);--soft:var(--muted-foreground,#a0a09a);--line:var(--border,#353532);--bad:var(--destructive,#ef6a63);--pop:var(--popover,#222220);--paper:var(--card,#1b1b1a)}}
body{margin:0;font:15px/1.5 var(--font-sans,system-ui);color:var(--ink);position:relative}
h1{font-size:clamp(22px,4.4vw,28px);line-height:1.2;letter-spacing:-.015em;font-weight:650;margin:4px 0 0;text-wrap:balance;max-width:24em}
h2{font-size:17px;font-weight:650;letter-spacing:-.005em;margin:32px 0 2px}h3{font-size:15px;font-weight:650;margin:0}p{margin:4px 0;text-wrap:pretty}
.muted,.lede,summary{color:var(--soft)}.muted,summary{font-size:13px}.lede{margin:0 0 10px}.n{font-variant-numeric:tabular-nums}
.dot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:8px;flex:none}
.claude-work{background:var(--s1);color:#fff}.claude-personal{background:var(--s2);color:#141414}.chatgpt{background:var(--s3);color:#141414}.gemini{background:var(--s4);color:#141414}
.solo{background:#fcfcfa;color-scheme:light dark}@media (prefers-color-scheme:dark){.solo{background:#161615}}.solo body{max-width:728px;margin:0 auto;padding:36px 20px 48px}
.tag{display:block;font-size:13px;color:var(--soft)}
aside,.lesson{background:color-mix(in srgb,var(--ink) 5%,transparent);border-radius:var(--r);padding:16px}aside strong{display:block}aside p{margin:2px 0 0}
.hotbox{margin-top:16px;background:none;box-shadow:inset 0 0 0 1.5px var(--bad)}
.lesson{margin-top:18px}.lesson h2{font-size:21px;letter-spacing:-.01em;margin:0 0 12px}.lesson strong{font-weight:650}
.ba{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:14px 24px;margin-bottom:14px}
.bub{width:fit-content;max-width:100%;box-sizing:border-box;margin-top:6px;padding:7px 12px;border:1px solid color-mix(in srgb,var(--ink) 22%,transparent);border-radius:14px 14px 14px 4px;color:var(--soft);overflow-wrap:anywhere}
.best{background:var(--paper);border-color:transparent;box-shadow:0 0 0 1px var(--line),0 1px 3px rgb(0 0 0/.06);color:var(--ink);padding:10px 14px;-webkit-user-select:all;user-select:all}
mark{background:none;color:inherit;font-weight:600;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:3px;text-decoration-color:color-mix(in srgb,var(--ink) 40%,transparent)}
sup{font-size:10px;font-weight:650;line-height:0;margin-left:1px;color:var(--soft)}
.adds{list-style:none;counter-reset:a;margin:8px 0 0;padding:0;font-size:13px;color:var(--soft)}.adds li{counter-increment:a;padding-left:20px;position:relative}.adds li::before{content:counter(a);position:absolute;left:2px;font-weight:650;font-size:11px;line-height:20px}
.reply{margin-top:10px}.reply b{font-weight:650;color:var(--ink)}
.follow{margin:18px 0 -4px;padding-left:12px;border-left:2px solid var(--line)}.follow strong{font-weight:650}q{color:var(--soft)}
.split{display:flex;gap:2px;height:28px;margin:10px 0}.split b{border-radius:4px;min-width:3px;font:600 12px/28px var(--font-sans,system-ui);padding-left:8px;box-sizing:border-box;white-space:nowrap}.split b:empty{padding:0}
.who{display:flex;flex-wrap:wrap;align-items:baseline;padding:2px 0}.who strong{font-weight:600;width:140px}.who .sum{width:44px;font-variant-numeric:tabular-nums;font-weight:600}
article{padding:12px 0 10px;border-top:1px solid var(--line)}article:first-of-type{margin-top:12px}.head{display:flex;justify-content:space-between;align-items:baseline;gap:16px}.head .n{color:var(--soft);font-size:13px;white-space:nowrap}
.why{color:var(--soft)}.why strong,.watch strong{font-weight:600;color:var(--ink)}.basis{white-space:nowrap;font-size:12px;color:var(--soft);background:color-mix(in srgb,var(--ink) 6%,transparent);border-radius:99px;padding:2px 9px;margin-left:2px}
.watch{border-top:1px solid var(--line);padding:12px 0 0;margin:12px 0 0}.watch+article{margin-top:12px}
summary{cursor:pointer;padding:6px 0;width:fit-content;border-radius:4px;list-style:none}summary::-webkit-details-marker{display:none}summary::after{content:"";display:inline-block;width:5px;height:5px;margin:0 0 2px 8px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}details[open]>summary::after{transform:rotate(225deg);margin-bottom:-1px}summary:hover{color:var(--ink)}
.rest{border-top:1px solid var(--line);padding-top:6px}.rest article:first-of-type{border:0;margin:0;padding-top:4px}ul{margin:0 0 8px;padding-left:18px;font-size:14px}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:0 40px;border-top:1px solid var(--line);margin-top:20px}.pair h2{margin-top:22px}.pair section{min-width:0}
.legend{display:flex;flex-wrap:wrap;gap:2px 16px;font-size:13px;color:var(--soft);margin:4px 0 2px}.dash{display:inline-block;width:14px;height:1.5px;margin:0 8px 4px 0;background:repeating-linear-gradient(90deg,var(--soft) 0 4px,transparent 4px 7px)}
.plot{position:relative;display:flex;gap:3px;height:${H + 52}px;padding-top:18px;box-sizing:border-box}
.typical{position:absolute;left:0;right:0;height:1.5px;background:repeating-linear-gradient(90deg,var(--soft) 0 4px,transparent 4px 7px);pointer-events:none}
.col{flex:1;min-width:0;border-radius:4px}.stack{height:${H}px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:1px;border-bottom:1px solid var(--line)}.stack b{width:min(18px,76%);display:block}.stack b:first-of-type{border-radius:3px 3px 0 0}.stack em{font:600 12px/1.4 var(--font-sans,system-ui)}
.col:hover .stack b{filter:brightness(1.08)}.day{height:33px;padding-top:4px;box-sizing:border-box;text-align:center;font-size:11px;line-height:1.25;color:var(--soft)}.now .day{color:var(--ink);font-weight:650}
.plans{margin:14px 0 6px}.plan>span:first-child{min-width:140px;white-space:nowrap}.plan{display:grid;grid-template-columns:max-content 1fr 40px;align-items:center;gap:0 10px;margin-bottom:12px}.plan strong{text-align:right;font-weight:650}.plan .muted{grid-column:1/-1;padding-left:18px}
.meter{height:6px;border-radius:3px;background:var(--line);overflow:hidden}.meter b{display:block;height:100%;min-width:3px;border-radius:3px}.hot{background:var(--bad)}
.scroll{overflow-x:auto}table{border-collapse:collapse;margin:4px 0 8px;font-size:13px;font-variant-numeric:tabular-nums}th,td{padding:4px 18px 4px 0;text-align:right;white-space:nowrap}th:first-child,td:first-child,.l{text-align:left}th{font-weight:500;color:var(--soft)}
.foot{margin-top:20px;border-top:1px solid var(--line);padding-top:8px}
#tip{position:absolute;z-index:2;pointer-events:none;white-space:pre;font-size:12px;line-height:1.5;padding:8px 11px;border-radius:8px;background:var(--pop);border:1px solid var(--line);box-shadow:0 4px 14px rgb(0 0 0/.12);display:none}#tip::first-line{font-weight:650}
:focus-visible{outline:2px solid var(--ring,var(--s1));outline-offset:2px}
@media (max-width:480px){.ba{grid-template-columns:minmax(0,1fr)}.who .muted{flex-basis:100%;padding-left:18px}.head{flex-wrap:wrap;gap:0 16px}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
</style></head><body>
<header>${data.demo ? `<div class="muted"><strong>Example with made-up data</strong></div>` : ""}<div class="muted">${when(data.until, { weekday: "long", month: "long", day: "numeric" })} · since ${when(data.since, DAYTIME)}</div><h1>${esc(headline)}</h1></header>
${alerts}${followUp}${lessonBox}
${answeredSection}
<div class="pair">${daysSection}${limitsSection}</div>
<div class="foot">${foot}</div>
<div id="tip" role="status"></div>
<script>
const tip=document.getElementById("tip");
for(const el of document.querySelectorAll("[data-tip]")){
  const show=()=>{tip.textContent=el.dataset.tip;tip.style.display="block";const a=el.getBoundingClientRect(),b=document.body.getBoundingClientRect(),mark=el.querySelector(".stack")?.firstElementChild?.getBoundingClientRect().top??a.top;
    tip.style.left=Math.max(0,Math.min(a.left-b.left+a.width/2-tip.offsetWidth/2,b.width-tip.offsetWidth))+"px";tip.style.top=(Math.min(mark,a.bottom-60)-b.top-tip.offsetHeight-8)+"px"};
  el.onmouseenter=el.onfocus=show;el.onmouseleave=el.onblur=()=>tip.style.display="none";
}
</script></body></html>`;
const page = arg("--out", SHARE ? "report-share.html" : "report.html");
fs.mkdirSync(path.dirname(page), { recursive: true });
fs.writeFileSync(page, html);
console.log(page);
// Remember the lesson, so tomorrow's report can follow up. Test runs and share pages don't count.
if (L && !SHARE && !process.argv.includes("--out")) {
  const all = load("lessons", []);
  const same = all.find((l) => l.day === data.untilDay && l.title === L.title);
  save("lessons", [...all.filter((l) => l !== same && (l.kept || l.day !== data.untilDay)), { day: data.untilDay, title: L.title, try: L.try ?? "", kept: same?.kept ?? false }]);
}
