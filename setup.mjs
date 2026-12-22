// First run: finds the AI tools on this computer, asks which are work or personal, and writes settings.local.json.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { coworkFolders } from "./local.mjs";
import { FILE } from "./settings.mjs";

if (fs.existsSync(FILE)) {
  console.log(`${FILE} already exists. Edit it, or delete it to start over.`);
  process.exit(0);
}
const HOME = os.homedir();
const has = (p) => fs.existsSync(path.join(HOME, p));
const claudeFolders = fs.readdirSync(HOME).filter((name) => /^\.claude(-|$)/.test(name) && has(`${name}/projects`)).sort();
const found = { cowork: coworkFolders().length > 0, chatgpt: has(".codex/sessions"), gemini: has(".t3/userdata/statev2.sqlite") && has(".gemini") };
if (!claudeFolders.length && !found.chatgpt && !found.gemini) {
  console.log("No Claude Code, Codex or Gemini logs were found on this computer, so there is nothing to report yet.");
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin });
const lines = rl[Symbol.asyncIterator]();
async function ask(question) {
  process.stdout.write(`${question} `);
  const { value, done } = await lines.next();
  if (done) { console.log("\nStopped. Nothing was saved."); process.exit(1); }
  return value.trim();
}
async function kind(what) {
  for (;;) {
    const answer = (await ask(`${what}: work or personal? (w/p)`)).toLowerCase();
    if (/^w(ork)?$/.test(answer)) return "work";
    if (/^p(ersonal)?$/.test(answer)) return "personal";
  }
}

console.log("Everything stays on this computer. This only asks how to label what it found.\n");
const settings = { workName: "", githubUser: "", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, reportTime: "17:30", claude: {} };
for (const folder of claudeFolders) settings.claude[folder] = await kind(`Claude Code login in ~/${folder}`);
if (found.cowork) settings.cowork = true;
if (found.chatgpt) settings.chatgpt = await kind("ChatGPT (Codex)");
if (found.gemini) settings.gemini = await kind("Gemini");
const anyWork = [...Object.values(settings.claude), settings.chatgpt, settings.gemini].includes("work");
do {
  settings.workName = await ask(`A word found in your work folders, repos or email, such as your company's name${anyWork ? "" : " (Enter if you have no work use)"}:`);
} while (anyWork && !settings.workName);
settings.githubUser = await ask("Your personal GitHub username (Enter to skip):");
settings.rules = [];
fs.writeFileSync(FILE, `${JSON.stringify(settings, null, 2)}\n`);
console.log(`\nSaved ${FILE}. Next: npm run report`);
rl.close();
