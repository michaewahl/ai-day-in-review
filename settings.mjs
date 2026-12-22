// Reads settings.local.json, which setup.mjs creates. It stays on this computer; git ignores it.
import fs from "node:fs";
import path from "node:path";

export const FILE = path.join(import.meta.dirname, "settings.local.json");
const KINDS = ["work", "personal"];

function stop(message) {
  console.error(`${message}\nRun "node setup.mjs" to create the settings, or see README.md.`);
  process.exit(1);
}

export function readSettings() {
  let s;
  try { s = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (error) { stop(`settings.local.json could not be read: ${error.message}`); }
  // A wrong guess here could count work prompts as personal and show their text, so stop instead.
  if (typeof s.workName !== "string") stop('settings.local.json has no workName. Use "" if you have no work use.');
  const kinds = [...Object.values(s.claude ?? {}), s.chatgpt, s.gemini].filter((k) => k !== undefined && k !== null);
  if (!kinds.length) stop("settings.local.json lists no AI tools.");
  if (kinds.some((k) => !KINDS.includes(k))) stop('Each tool in settings.local.json must be "work" or "personal".');
  if (kinds.includes("work") && !s.workName.trim()) stop("A tool is marked as work, but workName is empty.");
  const reportTime = s.reportTime ?? "17:30";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(reportTime)) stop('reportTime must look like "17:30".');
  return {
    workName: s.workName.trim().toLowerCase(),
    githubUser: (s.githubUser ?? "").trim().toLowerCase(),
    timeZone: s.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    reportTime,
    claude: s.claude ?? {},
    cowork: s.cowork === true,
    chatgpt: s.chatgpt ?? null,
    gemini: s.gemini ?? null,
    includeWorkText: s.includeWorkText === true,
    rules: s.rules ?? [],
  };
}
