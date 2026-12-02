import { afterAll, beforeAll, expect, test } from "bun:test";
import * as path from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { chat, fake, tag, Troop, repo, until } from "../rig.ts";

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
});

async function phone(k: Troop, signed: boolean): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  if (signed) {
    await ctx.addCookies([{ name: "montroop", value: k.cookie.slice("montroop=".length), url: k.url }]);
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  return page;
}

test.concurrent("the owner signs in with a code, opens an agent and gets its answer", async () => {
  const k = await Troop.up();
  await fake.next("j1: what's the plan?", { what: "reply", text: "The plan is ready." });
  const page = await phone(k, false);
  await page.goto(k.url + "/");
  const out = Bun.spawnSync(["bun", path.resolve(import.meta.dir, "../../Cli.ts"), "serve", "login"], { env: k.env() }).stdout.toString();
  await page.getByRole("textbox", { name: "code" }).fill(/\b(\d{6})\b/.exec(out)?.[1] ?? "");
  await page.keyboard.press("Enter");

  await page.getByRole("link", { name: /^Montroop(?!'s settings)/ }).click();
  await page.getByRole("textbox", { name: "Message Montroop" }).fill("j1: what's the plan?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("The plan is ready.").first().waitFor();
  expect(new URL(page.url()).pathname).toBe("/a/" + k.agent);
  await k.kill();
});

test.concurrent("the owner opens a subagent from what runs, reads its result, and sends it on", async () => {
  const k = await Troop.up();
  await fake.next("j2: fix the typo", { what: "reply", text: "Fixed the typo in README.md." });
  await fake.next("j2: and the other one", { what: "reply", text: "Fixed the other one too." });
  const s = await k.work("subagent", "typo", "j2: fix the typo", repo());
  await s.status("done");
  await until("its holder ended", () => s.holder() === null);
  const page = await phone(k, true);
  await page.goto(k.url + "/a/" + k.agent);

  await page.getByRole("button", { name: "Montroop", exact: true }).click();
  await page.getByRole("menuitem", { name: "Running" }).click();
  await page.getByRole("link", { name: /^typo/ }).click();
  await page.getByRole("heading", { name: "typo" }).waitFor();
  await page.getByText("Fixed the typo in README.md.", { exact: true }).last().waitFor();
  await page.getByRole("textbox", { name: "Message typo" }).fill("j2: and the other one");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("Fixed the other one too.", { exact: true }).last().waitFor();
  await until("its second run done", async () => (await s.page()).runs.map((r) => r.status).join() === "done,done");
  await k.kill();
});

test.concurrent("the owner sees in what runs a subagent's task and model, and that it waits on a usage limit till its reset, and opens it", async () => {
  const k = await Troop.up();
  await fake.next("j3: tally the herons", { what: "error", kind: "usage-limit", reset: Date.now() + 3600e3 });
  const [s] = await k.subagents({ task: "j3: tally the herons", name: "tally", model: "haiku-5.5", memory: false });
  await until("it waits on the limit", async () => (await s.page()).waits === "limit");
  const page = await phone(k, true);
  await page.goto(k.url + "/a/" + k.agent + "/running");

  const row = page.getByRole("link", { name: /^tally/ });
  await row.getByText("j3: tally the herons").waitFor();
  await row.getByText(/^haiku-5\.5/).waitFor();
  await row.getByText(/^Usage limit · resets .*\d\d:\d\d$/).waitFor();
  await row.click();
  await page.getByRole("heading", { name: "tally" }).waitFor();
  await page.getByText(/^Hit a usage limit: it goes on by itself at .*\d\d:\d\d\.$/).waitFor();
  expect(await page.getByText(/^Its turn failed/).count()).toBe(0);
  await k.api("POST", "/api/sessions/" + s.id + "/stop", {});
  await k.kill();
});

test.concurrent("the owner's settings page open on a mon shows what the mon changes of its own settings, keeping what the owner is typing", async () => {
  const k = await Troop.up();
  const t = tag();
  const page = await phone(k, true);
  await page.goto(k.url + "/a/" + k.agent + "/edit");
  await page.getByText("Prompt history").waitFor();
  await page.getByRole("textbox", { name: "Description" }).fill("Typed by the owner.");
  await fake.next(t + ": rename", { what: "tool", calls: [["settings", { action: "set", name: "Nova", about: "Watches the herons.", prompt: "You are Nova. Answer in haiku." }]] });
  await k.tell(t + ": rename");

  await until("the name shown", async () => await page.getByRole("textbox", { name: "Name" }).inputValue() === "Nova");
  expect(await page.getByRole("textbox", { name: "System prompt" }).inputValue()).toBe("You are Nova. Answer in haiku.");
  expect(await page.getByRole("textbox", { name: "Description" }).inputValue()).toBe("Typed by the owner.");
  await k.kill();
});

test.concurrent("the owner sees on the memory page who each pin holds for, and shows only one mon's", async () => {
  const k = await Troop.up();
  const pin = (id: number, text: string, mons: string[] | null) => ({ id, text, from: null, until: null, mons, made: "2026-11-01", used: "2026-11-02" });
  await Bun.write(path.join(k.dir, "pins.json"), JSON.stringify([pin(1, "Answer in Portuguese.", null), pin(2, "Track the heron count.", [k.agent])]));
  const page = await phone(k, true);
  await page.goto(k.url + "/a/" + k.agent + "/memory");

  await page.getByText("Shared · lasting · used 2026-11-02").waitFor();
  await page.getByText("Montroop · lasting · used 2026-11-02").waitFor();
  await page.getByRole("group", { name: "Show the pins of" }).getByRole("button", { name: "Montroop" }).click();
  await page.getByText("Answer in Portuguese.").waitFor({ state: "detached" });
  expect(await page.getByText("Track the heron count.").isVisible()).toBe(true);
  await k.kill();
});

test.concurrent("the owner watches a held turn go on through a server restart, its live text and its answer shown without a reload", async () => {
  const k = await Troop.up({ held: "*" });
  const t = tag();
  await fake.next(t + ": go on", { what: "tool", calls: [["date", { id: 7 }], ["schedules", {}], ["date", { id: 8 }]], pace: 4000 });
  const page = await phone(k, true);
  await page.goto(k.url + "/a/" + k.agent);
  await page.getByRole("textbox", { name: "Message Montroop" }).fill(t + ": go on");
  await page.getByRole("button", { name: "Send" }).click();
  await until("its call asked", async () => (await fake.seen(t + ": go on")).length > 0);
  await k.kill();
  await k.start();

  // the call it makes after the restart, live, before any is logged
  await page.getByText(/^schedules/).first().waitFor({ timeout: 20000 });
  expect((await chat(k)).filter((m) => m.kind === "tool")).toEqual([]);
  await page.getByText("Used 3 tools").waitFor({ timeout: 20000 });
  await k.kill();
});

test.concurrent("the owner writes the instructions for all mons in Settings, saved when left, and the ones before show in their history, a long line cut to the phone's width", async () => {
  const k = await Troop.up();
  const t = tag();
  const page = await phone(k, true);
  await page.goto(k.url + "/settings");
  const box = page.getByRole("textbox", { name: "Instructions" });
  const first = "Be brief about " + t + ", and keep every answer to one short line, whatever the user asks.";

  await box.fill(first);
  await box.blur();
  await until("them saved", async () => ((await k.api("GET", "/api/rules")).json as { prompt: string }).prompt === first);
  await box.fill("Answer in Portuguese.");
  await box.blur();
  const row = page.getByRole("navigation", { name: "Earlier instructions" }).getByRole("button", { name: first });
  await row.waitFor();
  const edge = await row.evaluate((b) => b.getBoundingClientRect().right);
  expect(edge).toBeLessThanOrEqual(412);
  expect(((await k.api("GET", "/api/rules")).json as { prompt: string }).prompt).toBe("Answer in Portuguese.");
  await k.kill();
});

test.concurrent("the owner types / and picks one of the devices' skills from the list, by tap or by keys", async () => {
  const k = await Troop.up();
  const t = tag();
  await k.device("box", {}, { ["deploy-" + t]: "Check a deploy.", ["release-" + t]: "Draft release notes.", ["review-" + t]: "Review a pull request." });
  const page = await phone(k, true);
  await page.goto(k.url + "/a/" + k.agent);
  const box = page.getByRole("textbox", { name: "Message Montroop" });
  const skills = page.getByRole("listbox", { name: "Skills" }).getByRole("option");

  await box.fill("/");
  await until("the skills listed", async () => (await skills.allInnerTexts()).length === 3);
  expect((await skills.allInnerTexts()).map((s) => s.split("\n")[0])).toEqual(["/deploy-" + t, "/release-" + t, "/review-" + t]);
  await skills.first().click();
  expect(await box.inputValue()).toBe("/deploy-" + t + " ");
  await page.getByRole("listbox", { name: "Skills" }).waitFor({ state: "detached" });

  await box.fill("/re");
  await until("the list filtered", async () => (await skills.allInnerTexts()).length === 2);
  await box.press("ArrowDown");
  expect(await skills.nth(1).getAttribute("aria-selected")).toBe("true");
  await box.press("Enter");
  expect(await box.inputValue()).toBe("/review-" + t + " ");

  await box.fill("/");
  await skills.first().waitFor();
  await box.press("Escape");
  await page.getByRole("listbox", { name: "Skills" }).waitFor({ state: "detached" });
  expect(await box.inputValue()).toBe("/");
  await k.kill();
});
