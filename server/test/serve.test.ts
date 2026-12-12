import net from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { auditLog } from "warren/server";
import * as logSvc from "../src/log.js";
import { testBao } from "./helpers.js";

let bao: ReturnType<typeof testBao>;
let base: string;

beforeAll(async () => {
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  bao = testBao({ env: { PORT: String(port), HOST: "127.0.0.1", MCP_DEV_USER: "Alice" } });
  base = `http://127.0.0.1:${port}`;
  await bao.app.start();
});
afterAll(() => bao.app.stop());

async function mcp(method: string, params: unknown) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  return JSON.parse(text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("") || text);
}
const call = async (name: string, args: unknown = {}) => {
  const out = await mcp("tools/call", { name, arguments: args });
  return { error: Boolean(out.result?.isError), data: out.result?.isError ? out.result.content[0].text : JSON.parse(out.result.content[0].text) };
};

test("MCP clients get their own tools, not the agent's, with reads marked read-only", async () => {
  const tools = (await mcp("tools/list", {})).result.tools;
  expect(Object.fromEntries(tools.map((t: any) => [t.name, t.annotations.readOnlyHint]))).toEqual({
    delete_entries: false, delete_food: false, get_daily_totals: true, get_food_log: true, get_profile: true,
    list_household_foods: true, log_entries: false, save_food: false, search_foods: true, set_targets: false, update_entries: false,
  });
  expect(tools.find((t: any) => t.name === "log_entries").inputSchema.properties.entries.items.properties.photo).toBeUndefined();
  expect(tools.find((t: any) => t.name === "search_foods").inputSchema.properties.query.description).toContain("laksa");
  expect((await (await fetch(`${base}/api/health`)).json()).app).toBe("bao");
});

test("the tools read the signed-in person's log", async () => {
  const alice = bao.user("Alice");
  logSvc.setTargets(bao.db, alice, { kcal: 1800 });
  logSvc.addEntry(bao.db, alice, { day: "2026-10-21", meal: "lunch", food_id: bao.foodId("Laksa") });
  logSvc.addEntry(bao.db, alice, { day: "2026-10-21", meal: "snacks", name: "Bun", nutrients: { kcal: 200 }, note: "shared" });
  logSvc.addEntry(bao.db, bao.user("Bob"), { day: "2026-10-21", meal: "lunch", food_id: bao.foodId("Kopi C") });

  const profile = (await call("get_profile")).data;
  expect(profile).toMatchObject({ name: "Alice", targets_per_day: { kcal: 1800 }, timezone: "Asia/Singapore", meals: ["breakfast", "lunch", "dinner", "snacks"] });

  const totals = (await call("get_daily_totals", { start_date: "2026-10-20", end_date: "2026-10-21" })).data;
  expect(totals.days.map((d: any) => [d.date, d.entries, d.kcal])).toEqual([["2026-10-20", 0, 0], ["2026-10-21", 2, 616.8]]);

  const log = (await call("get_food_log", { start_date: "2026-10-21", end_date: "2026-10-21" })).data;
  expect(log.days["2026-10-21"].lunch).toEqual([
    expect.objectContaining({ name: "Laksa", portion: "1 × bowl (604 g)", is_estimate: false, source: "SG FoodID", kcal: 416.8 }),
  ]);
  expect(log.days["2026-10-21"].snacks[0]).toMatchObject({ name: "Bun", is_estimate: true, source: "custom", note: "shared" });
  expect(log.days["2026-10-21"].breakfast).toEqual([]);

  expect((await call("search_foods", { query: "laksa" })).data.results[0]).toMatchObject({ name: "Laksa", source: "SG FoodID", per_100g: { kcal: 69 } });
  expect((await call("list_household_foods")).data).toEqual({ foods: [] });
});

test("bad ranges are refused with a reason", async () => {
  for (const [args, reason] of [
    [{ start_date: "nope", end_date: "2026-10-21" }, "YYYY-MM-DD"],
    [{ start_date: "2026-10-22", end_date: "2026-10-21" }, "before start_date"],
    [{ start_date: "2024-01-01", end_date: "2026-10-21" }, "at most 400 days"],
  ] as const) {
    const out = await call("get_daily_totals", args);
    expect([out.error, out.data]).toEqual([true, expect.stringContaining(reason)]);
  }
});

test("MCP clients log, change and delete the signed-in person's entries, and only theirs", async () => {
  const alice = bao.user("Alice");
  const bobs = logSvc.addEntry(bao.db, bao.user("Bob"), { day: "2026-11-02", meal: "lunch", food_id: bao.foodId("Kopi C") });

  const logged = (await call("log_entries", {
    entries: [
      { date: "2026-11-02", meal: "lunch", food_id: bao.foodId("Laksa") },
      { date: "2026-11-02", meal: "snacks", name: "Bun", kcal: 200, protein_g: 5 },
      { date: "2026-11-02", meal: "snacks", name: "No numbers" },
    ],
  })).data;
  expect(logged.logged.map((e: any) => [e.name, e.meal, e.kcal, e.is_estimate])).toEqual([["Laksa", "lunch", 416.8, false], ["Bun", "snacks", 200, true]]);
  expect(logged.errors).toEqual(["item 3: an item without a food_id needs kcal"]);
  expect(logged.day_totals).toEqual([expect.objectContaining({ date: "2026-11-02", kcal: 616.8 })]);
  const [laksa, bun] = logged.logged;
  expect(logSvc.getEntry(bao.db, alice, laksa.id).origin).toBe("manual");

  const log = (await call("get_food_log", { start_date: "2026-11-02", end_date: "2026-11-02" })).data;
  expect(log.days["2026-11-02"].lunch[0]).toMatchObject({ id: laksa.id, food_id: bao.foodId("Laksa"), source: "SG FoodID" });

  const updated = (await call("update_entries", {
    updates: [
      { entry_id: laksa.id, servings: 0.5 },
      { entry_id: bun.id, date: "2026-11-03", meal: "breakfast" },
      { entry_id: bobs.id, note: "mine now" },
    ],
  })).data;
  expect(updated.updated.map((e: any) => [e.id, e.date, e.meal, e.kcal])).toEqual([[laksa.id, "2026-11-02", "lunch", 208.4], [bun.id, "2026-11-03", "breakfast", 200]]);
  expect(updated.errors).toEqual([`#${bobs.id}: No entry with id ${bobs.id}`]);
  expect(updated.day_totals.map((d: any) => [d.date, d.kcal])).toEqual([["2026-11-02", 208.4], ["2026-11-03", 200]]);

  const deleted = (await call("delete_entries", { entry_ids: [bun.id, bobs.id] })).data;
  expect(deleted.deleted.map((e: any) => e.id)).toEqual([bun.id]);
  expect(deleted.errors).toHaveLength(1);
  expect(logSvc.getEntry(bao.db, bao.user("Bob"), bobs.id).note).toBeNull();

  expect((await call("set_targets", { kcal: 1700, fat_g: null })).data.targets_per_day).toMatchObject({ kcal: 1700, fat_g: null });
  expect(logSvc.targets(bao.db, alice).kcal).toBe(1700);
});

test("MCP clients create, edit and delete household foods, not reference ones", async () => {
  const made = (await call("save_food", {
    name: "Granola bar",
    nutrients: { basis: "per_serving", serving_grams: 40, kcal: 180, protein_g: 4, carb_g: 24, fat_g: 7 },
    aliases: ["oat bar"],
  })).data;
  expect(made).toMatchObject({ created: true, food: { name: "Granola bar", source: "Ours", per_100g: { kcal: 450 }, aliases: ["oat bar"] }, label_problems: [] });
  const id = made.food.food_id;

  const edited = (await call("save_food", { food_id: id, servings: [{ label: "half bar", grams: 20 }], aliases: ["muesli bar"] })).data;
  expect(edited.created).toBe(false);
  expect(edited.food.servings.map((s: any) => s.label)).toEqual(["serving", "half bar"]);
  expect(edited.food.aliases).toEqual(["oat bar", "muesli bar"]);

  const bad = (await call("save_food", { food_id: id, nutrients: { kcal: 100, sugar_g: 30, carb_g: 10 } })).data;
  expect(bad.label_problems).toContainEqual(expect.stringContaining("sugar"));

  expect(await call("save_food", { food_id: bao.foodId("Laksa"), name: "Mine" })).toEqual({ error: true, data: expect.stringContaining("reference data") });
  expect((await call("delete_food", { food_id: id })).data.deleted.name).toBe("Granola bar");
  expect((await call("list_household_foods")).data.foods).toEqual([]);
});

test("every change is in the audit log with who made it and how; reference foods are not", async () => {
  const before = auditLog(bao.db, { limit: 1000 }).length;
  const logged = (await call("log_entries", { entries: [{ date: "2026-11-05", meal: "dinner", name: "Soup", kcal: 150 }] })).data.logged[0];
  await call("delete_entries", { entry_ids: [logged.id] });
  const rows = auditLog(bao.db, { table: "entries", rowId: logged.id }).reverse();
  expect(rows.map((r) => [r.via, r.detail, r.action, r.userId])).toEqual([
    ["mcp", "log_entries", "insert", bao.user("Alice").id],
    ["mcp", "delete_entries", "delete", bao.user("Alice").id],
  ]);
  expect(rows[1]!.before).toMatchObject({ name: "Soup", kcal: 150, date: "2026-11-05" });
  expect(auditLog(bao.db, { limit: 1000 }).filter((r) => r.table === "foods" && r.after?.source !== "ours" && r.before?.source !== "ours")).toEqual([]);
  expect(auditLog(bao.db, { limit: 1000 }).length).toBe(before + 2);
});
