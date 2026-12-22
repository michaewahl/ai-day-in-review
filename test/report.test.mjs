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
// A copy of the app, and an empty home folder on every system. Your own logs are never read.
function newUser() {
  const app = temp();
  const home = temp();
  for (const file of fs.readdirSync(ROOT).filter((name) => name.endsWith(".mjs"))) fs.copyFileSync(path.join(ROOT, file), path.join(app, file));
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: path.join(home, "AppData/Roaming"), LOCALAPPDATA: path.join(home, "AppData/Local") };
  const run = (script, input = "", ...flags) => spawnSync("node", [script, ...flags], { cwd: app, env, input, encoding: "utf8" });
  const write = (file, row) => {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
    fs.writeFileSync(path.join(home, file), JSON.stringify(row));
  };
  let id = 0;
  const log = (folder, text, cwd = "/nowhere/app") => write(`${folder}/projects/p/${++id}.jsonl`, { type: "user", sessionId: `s${id}`, uuid: `u${id}`, cwd, timestamp: new Date(Date.now() - 60_000).toISOString(), promptSource: "typed", origin: { kind: "human" }, entrypoint: "cli", message: { content: text } });
  return { app, run, write, log, data: () => json(path.join(app, "out/data.json")) };
}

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
  const { app, run, log, data } = newUser();
  fs.writeFileSync(path.join(app, "settings.local.json"), JSON.stringify({ workName: "acme", timeZone: "UTC", claude: { ".claude": "work", ".claude-home": "personal" } }));
  log(".claude", "text from work");
  log(".claude-home", "text from home");
  log(".claude-home", "text from a work folder", "/nowhere/acme-api");
  log(".claude-home", "text from a Windows work folder", "C:\\code\\acme-web");
  log(".claude-home", "text from an AI test run", "/private/tmp/claude-501/project/session/scratchpad/try");
  log(".claude-home", "text from a Windows AI test run", "C:\\Users\\me\\AppData\\Local\\Temp\\claude\\project\\session\\scratchpad\\try");
  const collect = run("collect.mjs", "", "--quiet");
  assert.equal(collect.status, 0, collect.stderr);
  assert.deepEqual(data().groups.map((g) => g.project).sort(), ["acme-api", "acme-web", "app", "app"]);
  assert.deepEqual(data().groups.flatMap((g) => g.samples), ["text from home"]);
});

test("a new user can go from setup to a first page", () => {
  const { app, run, write, log, data } = newUser();
  log(".claude", "plan my trip");
  const folder = process.platform === "win32" ? "AppData/Local/Packages/Claude_abc/LocalCache/Roaming" : "Library/Application Support";
  const cowork = `${folder}/Claude/local-agent-mode-sessions/a/b/local_1`;
  write(`${cowork}.json`, { sessionId: "c1", title: "Trip", createdAt: Date.now() - 60_000 });
  write(`${cowork}/audit.jsonl`, { type: "user", uuid: "c1", timestamp: new Date(Date.now() - 60_000).toISOString(), message: { content: "sort my receipts" } });
  const setup = run("setup.mjs", "p\n\n\n");
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  for (const script of ["collect.mjs", "render.mjs"]) { const step = run(script); assert.equal(step.status, 0, step.stderr); }
  assert.deepEqual(data().groups.flatMap((g) => g.samples).sort(), ["plan my trip", "sort my receipts"]);
  assert.match(fs.readFileSync(path.join(app, "out/report.html"), "utf8"), /2 prompts/);
});
