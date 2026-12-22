// Small files the report remembers between days. They stay on this Mac; git ignores *.local.json.
import fs from "node:fs";
import path from "node:path";

const at = (name) => path.join(import.meta.dirname, `${name}.local.json`);
export const load = (name, empty) => (fs.existsSync(at(name)) ? JSON.parse(fs.readFileSync(at(name), "utf8")) : empty);
export const save = (name, value) => fs.writeFileSync(at(name), `${JSON.stringify(value, null, 2)}\n`);
