import { spawn } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import console from "node:console";

// Keep the package dev command separate from the framework command in vercel.json.
const cli = fileURLToPath(
  new URL("../node_modules/vercel/dist/vc.js", import.meta.url),
);
const child = spawn(process.execPath, [cli, "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
});
child.on("error", (error) => {
  console.error(`無法啟動 Vercel：${error.message}`);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
