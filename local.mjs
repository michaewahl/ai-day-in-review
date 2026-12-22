// Small files the report remembers between days. They stay on this computer; git ignores *.local.json.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const at = (name) => path.join(import.meta.dirname, `${name}.local.json`);
export const load = (name, empty) => (fs.existsSync(at(name)) ? JSON.parse(fs.readFileSync(at(name), "utf8")) : empty);
export const save = (name, value) => fs.writeFileSync(at(name), `${JSON.stringify(value, null, 2)}\n`);

// Where the Claude desktop app keeps Cowork sessions. On Windows it depends on how the app was installed: normally, or as a Store package.
export function coworkFolders() {
  const { APPDATA, LOCALAPPDATA } = process.env;
  const apps = [path.join(os.homedir(), "Library/Application Support")];
  if (APPDATA) apps.push(APPDATA);
  if (LOCALAPPDATA) {
    const packages = path.join(LOCALAPPDATA, "Packages");
    const claude = fs.existsSync(packages) ? fs.readdirSync(packages).filter((name) => name.startsWith("Claude_")) : [];
    apps.push(...claude.map((name) => path.join(packages, name, "LocalCache/Roaming")));
  }
  return apps.map((app) => path.join(app, "Claude/local-agent-mode-sessions")).filter((folder) => fs.existsSync(folder));
}
