// Saves the user's reply to a report, for later reports to use.
//   node reply.mjs keep                              keep the latest lesson in the playbook ("drop" undoes it)
//   node reply.mjs reason "<group key>" "<reason>"   correct a guessed reason. Group keys are in out/data.json.
import fs from "node:fs";
import path from "node:path";
import { load, save } from "./local.mjs";

const [action, key, reason] = process.argv.slice(2);
if (action === "keep" || action === "drop") {
  const lessons = load("lessons", []);
  const latest = lessons.at(-1);
  if (!latest) throw new Error("No lesson has been saved yet.");
  latest.kept = action === "keep";
  save("lessons", lessons);
  console.log(`${latest.kept ? "Kept" : "Dropped"}: ${latest.title} (${latest.day})`);
} else if (action === "reason" && key && reason?.trim()) {
  const { groups } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "out/data.json"), "utf8"));
  if (!groups.some((g) => g.key === key)) throw new Error(`No such group. Use one of: ${groups.map((g) => g.key).join(", ")}`);
  save("reasons", { ...load("reasons", {}), [key]: reason.trim() });
  console.log(`Saved the reason for ${key}`);
} else {
  console.error('Use: node reply.mjs keep | drop | reason "<group key>" "<reason>"');
  process.exit(1);
}
