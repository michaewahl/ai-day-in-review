// Opens a finished page in the default browser: node open.mjs out/report.html
import { spawn } from "node:child_process";
import path from "node:path";

const file = path.resolve(process.argv[2]);
const opener = { darwin: "open", win32: "explorer.exe" }[process.platform] ?? "xdg-open";
console.log(`Opening ${file}`);
spawn(opener, [file], { stdio: "ignore", detached: true })
  .on("error", () => console.log("It didn't open by itself. Open that file in your browser."))
  .unref();
