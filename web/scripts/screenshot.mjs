#!/usr/bin/env node
/**
 * npm run screenshot -- / /history [--size 1280x860] [--dark]
 *
 * Starts Bao with fresh made-up data (targets and two weeks of meals below), signed in as Alex, and
 * saves a PNG of each path to screenshots/ (gitignored). Uses $CHROME_PATH, or Playwright's own
 * Chromium. There is no Anthropic key, so Bao's agent doesn't answer.
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = path.dirname(WEB);
const SERVER = path.join(ROOT, "server");

// --- Bao's made-up data ------------------------------------------------------------------------------

function seedBeforeStart(_env) {} // the reference foods load on start

/** Each meal's choices: a search for a reference food and the grams eaten. */
const MENU = {
  breakfast: [["kaya toast", 80], ["soft boiled egg", 100], ["kopi", 250], ["oats", 60], ["banana", 120]],
  lunch: [["chicken rice", 380], ["fish soup", 450], ["laksa", 500], ["nasi lemak", 350], ["yong tau foo", 400]],
  dinner: [["fried rice", 350], ["char kway teow", 380], ["salmon", 150], ["stir fried kai lan", 150], ["brown rice", 180]],
  snacks: [["apple", 150], ["teh tarik", 250], ["almonds", 30], ["greek yoghurt", 150]],
};

/** Targets and two weeks of meals, the same every run; today has no dinner yet. */
async function seedAfterSignIn(api) {
  const call = async (res) => {
    if (!res.ok()) throw new Error(`${res.url()} ${res.status()} ${await res.text()}`);
    return res.json();
  };
  await call(await api.patch("/api/me", { data: { targets: { kcal: 2000, protein_g: 110, carb_g: 230, fat_g: 65 } } }));
  const { today } = await call(await api.get("/api/me"));
  const foods = {};
  for (const [q] of Object.values(MENU).flat()) {
    const { results } = await call(await api.get(`/api/foods/search?q=${encodeURIComponent(q)}&limit=1`));
    if (results[0]) foods[q] = results[0].id;
  }
  let n = 7;
  const random = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let back = 13; back >= 0; back--) {
    const date = new Date(Date.parse(`${today}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
    for (const [meal, items] of Object.entries(MENU)) {
      if ((back === 0 && meal === "dinner") || (meal === "snacks" && random() < 0.4)) continue;
      const choices = items.filter(([q]) => foods[q]);
      const count = meal === "breakfast" ? 2 : meal === "snacks" ? 1 : random() < 0.35 ? 2 : 1;
      for (let k = count; k > 0 && choices.length; k--) {
        const [q, grams] = choices.splice(Math.floor(random() * choices.length), 1)[0];
        await call(await api.post("/api/entries", { data: { date, meal, food_id: foods[q], grams } }));
      }
    }
  }
}

// --- the rest is the same in Cache and Bao ----------------------------------------------------------

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: { size: { type: "string", default: "390x844" }, dark: { type: "boolean", default: false } },
});
const [width, height] = opts.size.split("x").map(Number);
const tsx = path.join(SERVER, "node_modules", ".bin", "tsx");

execFileSync("npm", ["run", "build"], { cwd: WEB, stdio: ["ignore", "ignore", "inherit"] });

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "screenshot-"));
const port = 8000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  DATA_DIR: dataDir,
  STATIC_DIR: path.join(WEB, "build"),
  HOST: "127.0.0.1",
  PORT: String(port),
  PUBLIC_URL: base,
  DEV_LOGIN: "true",
  TIMEZONE: "Asia/Singapore",
  OIDC_ISSUER: "",
  ANTHROPIC_API_KEY: "",
};
seedBeforeStart(env);
const server = spawn(tsx, ["src/main.ts"], { cwd: SERVER, env, stdio: ["ignore", "ignore", "inherit"] });
process.on("exit", () => {
  server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});
for (let i = 0; ; i++) {
  if (i > 120) throw new Error("the server didn't start");
  if (await fetch(`${base}/api/auth/config`).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 500));
}

// Warren's CSRF guard wants x-warren on API writes.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const context = await browser.newContext({
  baseURL: base,
  viewport: { width, height },
  deviceScaleFactor: 2,
  colorScheme: opts.dark ? "dark" : "light",
  reducedMotion: "reduce",
  extraHTTPHeaders: { "x-warren": "1" },
});
await context.request.post("/api/auth/dev-login", { data: { name: "Alex" } });
await seedAfterSignIn(context.request);

const out = path.join(ROOT, "screenshots");
fs.mkdirSync(out, { recursive: true });
const page = await context.newPage();
for (const target of positionals.length ? positionals : ["/"]) {
  await page.goto(target, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const name = target.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "home";
  const file = path.join(out, `${name}${opts.dark ? "-dark" : ""}.png`);
  await page.screenshot({ path: file });
  console.log(file);
}
await browser.close();
process.exit(0);
