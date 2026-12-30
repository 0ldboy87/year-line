// Starts one isolated, headless Obsidian per part and runs the parts side by side.
// OBSIDIAN_BIN: the Obsidian binary. TEMPLATER_DIR: a Templater plugin folder (optional).
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const bin = process.env.OBSIDIAN_BIN ?? "/snap/obsidian/current/app/obsidian";
const templater = process.env.TEMPLATER_DIR;
mkdirSync(join(root, ".e2e"), { recursive: true });
const seed = join(root, ".e2e/seed");
rmSync(seed, { recursive: true, force: true });
execFileSync(join(root, "make-test-vault.sh"), [seed]);

async function part(name, port) {
  const dir = mkdtempSync(join(root, ".e2e", `${name}-`));
  const vault = join(dir, "vault");
  const plugins = join(vault, ".obsidian/plugins");
  cpSync(seed, vault, { recursive: true, filter: (f) => !f.includes("plugins/") });
  cpSync(join(root, "dist"), join(plugins, "year-line"), { recursive: true });
  cpSync(join(root, "tests/settings.json"), join(plugins, "year-line/data.json"));
  if (templater)
    for (const f of ["main.js", "manifest.json", "styles.css"])
      if (existsSync(join(templater, f))) cpSync(join(templater, f), join(plugins, "templater-obsidian", f));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "data/obsidian.json"),
    JSON.stringify({ vaults: { ["a".repeat(16)]: { path: vault, ts: Date.now(), open: true } } }));
  const log = openSync(join(dir, "obsidian.log"), "w");
  const app = spawn(bin, [`--user-data-dir=${join(dir, "data")}`, `--remote-debugging-port=${port}`,
    "--ozone-platform=headless", "--no-sandbox", "--disable-gpu"], { cwd: dir, stdio: ["ignore", log, log] });
  const env = { ...process.env, E2E_PORT: String(port), E2E_SHOTS: join(root, ".e2e/shots"), E2E_TEMPLATER: templater ? "1" : "" };
  const test = spawn(process.execPath, [join(import.meta.dirname, `${name}.mjs`)], { env, timeout: 90_000 });
  let out = "";
  for (const s of [test.stdout, test.stderr]) s.on("data", (d) => (out += d));
  const code = await new Promise((r) => test.on("exit", r));
  const closed = new Promise((r) => app.on("exit", r));
  app.kill();
  await closed;
  console.log(`== ${name} (${code === 0 ? "ok" : "FAILED"})\n${out}`);
  if (code === 0) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return code === 0;
}

mkdirSync(join(root, ".e2e/shots"), { recursive: true });
const results = await Promise.all([part("edit", 9341), part("create", 9342), part("categories", 9343), part("project", 9344)]);
process.exit(results.every(Boolean) ? 0 : 1);
