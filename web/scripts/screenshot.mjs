#!/usr/bin/env node
/**
 * Screenshots of Bao with made-up data, for checking UI work and for PR descriptions.
 *
 *   cd web && npm run screenshot -- / /history /foods --size phone,desktop --theme both
 *
 * Builds the web app, starts the server on a free port with a fresh database and dev login, signs in
 * as "Alex", logs two weeks of made-up meals through the API (seedAfterSignIn below) and saves one
 * PNG per path, size and theme to screenshots/ at the repo root (gitignored). Run `npm run screenshot -- --help` for the options. `--serve` leaves the
 * seeded app running instead, for driving it with your own Playwright code.
 *
 * The browser is the first of: $CHROME_PATH (Claude Code cloud sessions set it), an installed
 * Chrome or Chromium, Playwright's own Chromium (`npx playwright install chromium`), or
 * @sparticuz/chromium if it is installed.
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = path.dirname(WEB);
const SERVER = path.join(ROOT, "server");
const USER = "Alex";
const TIMEZONE = "Asia/Singapore";
/** Warren refuses API writes without this header (its CSRF guard). */
const API_HEADERS = { "x-warren": "1" };
const SIZES = { phone: [390, 844], desktop: [1280, 860] };

const HELP = `Usage: npm run screenshot -- [path ...] [options]

  path              App paths to capture, e.g. / /history /foods (default: /)
  --size LIST       phone, desktop or WIDTHxHEIGHT, comma-separated (default: phone)
  --theme T         light, dark or both (default: light)
  --click SEL       Click this selector after each page loads (repeatable, in order)
  --wait MS         Extra wait after loading and clicking (default: 300)
  --full            Capture the whole page, not just the viewport
  --prefix P        Put P- in front of each file name, e.g. before or after
  --out DIR         Where to save (default: <repo>/screenshots)
  --no-build        Use the existing web/build instead of building first
  --serve           Start the seeded app, print its address and wait (Ctrl-C to stop)`;

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    size: { type: "string", default: "phone" },
    theme: { type: "string", default: "light" },
    click: { type: "string", multiple: true, default: [] },
    wait: { type: "string", default: "300" },
    full: { type: "boolean", default: false },
    prefix: { type: "string", default: "" },
    out: { type: "string", default: path.join(ROOT, "screenshots") },
    build: { type: "boolean", default: true },
    "no-build": { type: "boolean", default: false },
    serve: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});
if (opts.help) {
  console.log(HELP);
  process.exit(0);
}

// --- the app's made-up data: the one part that differs between Cache and Bao ----------------------

/** Fill the fresh data directory before the server starts. Bao's reference foods load on start. */
function seedBeforeStart(_env) {}

/** Each meal's choices: a search for a reference food and the grams eaten. */
const MENU = {
  breakfast: [["kaya toast", 80], ["soft boiled egg", 100], ["kopi", 250], ["oats", 60], ["banana", 120]],
  lunch: [["chicken rice", 380], ["fish soup", 450], ["laksa", 500], ["nasi lemak", 350], ["yong tau foo", 400]],
  dinner: [["fried rice", 350], ["char kway teow", 380], ["salmon", 150], ["stir fried kai lan", 150], ["brown rice", 180]],
  snacks: [["apple", 150], ["teh tarik", 250], ["almonds", 30], ["greek yoghurt", 150]],
};

/** Add anything that needs a signed-in person, through the app's own API: targets, a household
 * food and two weeks of meals, the same every run. Today has no dinner yet. */
async function seedAfterSignIn(api) {
  const ok = async (res) => {
    if (!res.ok()) fail(`Seeding failed: ${res.url()} ${res.status()} ${await res.text()}`);
    return res.json();
  };
  await ok(await api.patch("/api/me", { data: { targets: { kcal: 2000, protein_g: 110, carb_g: 230, fat_g: 65 } } }));
  await ok(
    await api.post("/api/foods", {
      data: {
        name: "Overnight oats",
        description: "Oats, milk, chia and berries",
        basis: "per_serving",
        serving_grams: 250,
        nutrients: { kcal: 380, protein_g: 18, carb_g: 52, fat_g: 11, fibre_g: 9 },
      },
    }),
  );
  const { today } = await ok(await api.get("/api/me"));
  const foods = {};
  for (const items of Object.values(MENU)) {
    for (const [q] of items) {
      const { results } = await ok(await api.get(`/api/foods/search?q=${encodeURIComponent(q)}&limit=1`));
      if (results[0]) foods[q] = results[0].id;
    }
  }
  let n = 7;
  const next = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let back = 13; back >= 0; back--) {
    const date = new Date(Date.parse(`${today}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
    for (const [meal, items] of Object.entries(MENU)) {
      if (back === 0 && meal === "dinner") continue;
      if (meal === "snacks" && next() < 0.4) continue;
      const choices = items.filter(([q]) => foods[q]);
      const count = meal === "breakfast" ? 2 : meal === "snacks" ? 1 : next() < 0.35 ? 2 : 1;
      for (let k = count; k > 0 && choices.length; k--) {
        const [q, grams] = choices.splice(Math.floor(next() * choices.length), 1)[0];
        await ok(await api.post("/api/entries", { data: { date, meal, food_id: foods[q], grams } }));
      }
    }
  }
}

// --- the rest is the same in Cache and Bao ----------------------------------------------------------

function tsx() {
  const bin = path.join(SERVER, "node_modules", ".bin", "tsx");
  if (!fs.existsSync(bin)) fail("The server's packages aren't installed: run `npm ci` in server/ first.");
  return bin;
}

function fail(message) {
  console.error(`screenshot: ${message}`);
  process.exit(1);
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function launchBrowser() {
  let playwright;
  try {
    playwright = await import("playwright-core");
  } catch {
    fail("playwright-core isn't installed: run `npm install` in web/ first.");
  }
  const { chromium } = playwright;
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  try {
    candidates.push(chromium.executablePath()); // Playwright's own, after `npx playwright install chromium`
  } catch {}
  const found = candidates.find((p) => p && fs.existsSync(p) && !isSnapStub(p));
  if (found) return chromium.launch({ executablePath: found });
  try {
    const sparticuz = (await import("@sparticuz/chromium")).default;
    return chromium.launch({ executablePath: await sparticuz.executablePath(), args: sparticuz.args });
  } catch {}
  fail(
    "No Chrome or Chromium found. Set CHROME_PATH, install Chrome, run `npx playwright install chromium`, " +
      "or `npm install --no-save @sparticuz/chromium` in web/.",
  );
}

/** Ubuntu's chromium packages are a script that installs the snap, which doesn't run in containers. */
function isSnapStub(file) {
  try {
    return fs.statSync(file).size < 10_000 && fs.readFileSync(file, "utf8").includes("snap");
  } catch {
    return false;
  }
}

async function waitForServer(base, child) {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) fail("The server stopped while starting; its output is above.");
    try {
      if ((await fetch(`${base}/api/auth/config`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  fail("The server didn't start within a minute.");
}

function sizesFrom(list) {
  return list.split(",").map((s) => {
    const name = s.trim();
    if (SIZES[name]) return { name, width: SIZES[name][0], height: SIZES[name][1] };
    const m = /^(\d+)x(\d+)$/.exec(name);
    if (!m) fail(`Unknown size "${name}": use phone, desktop or WIDTHxHEIGHT.`);
    return { name, width: Number(m[1]), height: Number(m[2]) };
  });
}

function fileName(page, size, theme) {
  const slug =
    page
      .replace(/^\/+|\/+$/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "home";
  return [opts.prefix, slug, size, theme].filter(Boolean).join("-") + ".png";
}

const pages = positionals.length ? positionals : ["/"];
const sizes = sizesFrom(opts.size);
const themes = opts.theme === "both" ? ["light", "dark"] : [opts.theme];
if (!themes.every((t) => t === "light" || t === "dark")) fail("--theme is light, dark or both.");

if (opts.build && !opts["no-build"]) {
  console.log("screenshot: building the web app");
  execFileSync("npm", ["run", "build"], { cwd: WEB, stdio: ["ignore", "ignore", "inherit"] });
}
if (!fs.existsSync(path.join(WEB, "build", "index.html"))) fail("web/build is missing: run without --no-build.");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "screenshot-data-"));
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  DATA_DIR: dataDir,
  STATIC_DIR: path.join(WEB, "build"),
  HOST: "127.0.0.1",
  PORT: String(port),
  PUBLIC_URL: base,
  DEV_LOGIN: "true",
  TIMEZONE,
  OIDC_ISSUER: "",
  OIDC_CLIENT_ID: "",
  OIDC_CLIENT_SECRET: "",
  ANTHROPIC_API_KEY: "",
};
seedBeforeStart(env);
const server = spawn(tsx(), ["src/main.ts"], { cwd: SERVER, env, stdio: ["ignore", "ignore", "inherit"] });
const stop = () => {
  server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
};
process.on("exit", stop);
process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));
await waitForServer(base, server);

const { request } = await import("playwright-core");
const api = await request.newContext({ baseURL: base, extraHTTPHeaders: API_HEADERS });
const signIn = await api.post("/api/auth/dev-login", { data: { name: USER } });
if (!signIn.ok()) fail(`Dev sign-in failed: ${signIn.status()}`);
await seedAfterSignIn(api);
await api.dispose();

if (opts.serve) {
  console.log(`screenshot: the app is at ${base} with made-up data.`);
  console.log(`screenshot: sign in by picking ${USER} on its sign-in page, or POST ${base}/api/auth/dev-login with {"name": "${USER}"} and the header x-warren: 1.`);
  console.log("screenshot: Ctrl-C to stop.");
  await new Promise(() => {});
}

fs.mkdirSync(opts.out, { recursive: true });
const browser = await launchBrowser();
const saved = [];
try {
  for (const size of sizes) {
    for (const theme of themes) {
      const context = await browser.newContext({
        baseURL: base,
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: 2,
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      const res = await context.request.post("/api/auth/dev-login", { data: { name: USER }, headers: API_HEADERS });
      if (!res.ok()) fail(`Dev sign-in failed: ${res.status()}`);
      const page = await context.newPage();
      for (const target of pages) {
        await page.goto(target, { waitUntil: "networkidle" });
        for (const selector of opts.click) {
          await page.click(selector);
          await page.waitForLoadState("networkidle");
        }
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(Number(opts.wait));
        const file = path.join(opts.out, fileName(target, size.name, theme));
        await page.screenshot({ path: file, fullPage: opts.full });
        saved.push(file);
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
for (const file of saved) console.log(file);
process.exit(0);
