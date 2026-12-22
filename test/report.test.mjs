// Checks the promises that matter most: work text stays out, quotes are real, and share pages hold nothing private.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const ROOT = path.join(import.meta.dirname, "..");
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ai-day-in-review-"));
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function render(notes = json(path.join(ROOT, "demo/notes.json")), ...flags) {
  const dir = temp();
  fs.writeFileSync(path.join(dir, "notes.json"), JSON.stringify(notes));
  const run = spawnSync("node", ["render.mjs", "--data", "demo/data.json", "--notes", path.join(dir, "notes.json"), "--out", path.join(dir, "page.html"), ...flags], { cwd: ROOT, encoding: "utf8" });
  return { ...run, html: run.status === 0 ? fs.readFileSync(path.join(dir, "page.html"), "utf8") : "" };
}

test("the page shows the lesson and the reader's own prompts", () => {
  const { html } = render();
  assert.match(html, /Say what better means/);
  assert.match(html, /make the packing list better/);
});

test("a quote that isn't in the data stops the build", () => {
  const notes = json(path.join(ROOT, "demo/notes.json"));
  notes.lesson.quotes = ["I never typed this"];
  const run = render(notes);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /not in data.json/);
});

test("the share page has no prompts, project names or plan limits", () => {
  const { html } = render(undefined, "--share");
  assert.match(html, /Say what better means/);
  const { groups } = json(path.join(ROOT, "demo/data.json"));
  for (const secret of [...groups.flatMap((g) => [g.project, ...g.samples, ...g.titles]), "Trip planner", "Plan limits", "credit"]) assert.ok(!html.includes(secret), secret);
});

test("work prompts are counted, but their text is never saved", () => {
  const app = temp();
  const home = temp();
  for (const file of ["collect.mjs", "limits.mjs", "local.mjs", "settings.mjs"]) fs.copyFileSync(path.join(ROOT, file), path.join(app, file));
  fs.writeFileSync(path.join(app, "settings.local.json"), JSON.stringify({ workName: "acme", timeZone: "UTC", claude: { ".claude": "work", ".claude-home": "personal" } }));
  const log = (folder, text, cwd = "/nowhere/app") => {
    fs.mkdirSync(path.join(home, folder, "projects/p"), { recursive: true });
    fs.writeFileSync(path.join(home, folder, `projects/p/${path.basename(cwd)}.jsonl`), JSON.stringify({ type: "user", sessionId: folder + cwd, uuid: folder + cwd, cwd, timestamp: new Date(Date.now() - 60_000).toISOString(), promptSource: "typed", origin: { kind: "human" }, entrypoint: "cli", message: { content: text } }));
  };
  log(".claude", "text from work");
  log(".claude-home", "text from home");
  log(".claude-home", "text from a work folder", "/nowhere/acme-api");
  log(".claude-home", "text from an AI test run", "/private/tmp/claude-501/project/session/scratchpad/try");
  const run = spawnSync("node", ["collect.mjs", "--quiet"], { cwd: app, env: { ...process.env, HOME: home }, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const saved = fs.readFileSync(path.join(app, "out/data.json"), "utf8");
  assert.equal(JSON.parse(saved).groups.length, 3);
  assert.ok(saved.includes("text from home"));
  assert.ok(!saved.includes("text from work"));
  assert.ok(!saved.includes("text from a work folder"));
  assert.ok(!saved.includes("text from an AI test run"));
});
