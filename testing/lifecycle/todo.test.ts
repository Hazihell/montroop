import { afterAll, expect, test } from "bun:test";
import { chat, down, fake, gate, tag, Troop, until, waiting } from "../rig.ts";

afterAll(down);

const HEAD = "Your todo list's open and doing items, as id|state|text, done ones left out (the todo tool changes it):";

const inside_json = (text: string) => JSON.stringify(text).slice(1, -1);

const sent = async (match: string) => JSON.stringify(await until("a request with " + match, async () => await fake.body(match)));

async function turn(k: Troop, text: string): Promise<void> {
  await k.tell(text);
  await until("its turn on " + text, async () => {
    const all = await chat(k);
    return all.slice(all.findIndex((m) => m.text === text)).some((m) => m.kind === "reply");
  });
}

test.concurrent("a mon's todo list lasts across turns and a server restart: each turn carries its open and doing items, with the user's changes, and none done", async () => {
  const k = await Troop.up();
  const t = tag();
  await fake.next(t + ": plan", { what: "tool", calls: [["todo", { action: "add", items: [{ text: "Rotate the " + t + " keys" }, { text: "Tell the " + t + " team", topic: "ops" }] }]] });
  await turn(k, t + ": plan");

  await turn(k, t + ": later");
  expect(await sent(t + ": later")).toContain(inside_json(HEAD + "\n1|open|Rotate the " + t + " keys\n2|open|[ops] Tell the " + t + " team\n\n"));

  const ticked = await k.api("POST", "/api/agents/" + k.agent + "/todo", { action: "update", items: [{ id: 1, state: "done" }] });
  expect(ticked).toEqual({ status: 200, json: { todo: [{ id: 1, text: "Rotate the " + t + " keys", state: "done", topic: null }, { id: 2, text: "Tell the " + t + " team", state: "open", topic: "ops" }] } });
  await k.kill();
  await k.start();

  await turn(k, t + ": after");
  expect(await sent(t + ": after")).toContain(inside_json(HEAD + "\n2|open|[ops] Tell the " + t + " team\n\n"));
});

test.concurrent("a mon's open todo items stay in its turns once the turn that added them is summarized", async () => {
  const k = await Troop.up();
  const t = tag();
  const herons = "Count the " + t + " herons" + " on the far shore of the lake".repeat(12);
  await fake.next(t + ": plan", { what: "tool", calls: [["todo", { action: "add", items: [{ text: herons, state: "doing" }, { text: "Tell the user", state: "done" }] }]] });
  await turn(k, t + ": plan");
  await until("the summary of the call that added them", async () => (await fake.seen("Compaction: Count the " + t + " herons")).length > 0);

  await turn(k, t + ": now");
  const now = await sent(t + ": now");
  expect(now).toContain(inside_json(HEAD + "\n1|doing|" + herons + "\n\n"));
  expect(now).not.toContain(inside_json("|done|Tell the user"));
});

test.concurrent("a submon's todo list is its own: its open items open each later run of its, and come back, with the owner's changes, once its provider compacted its context", async () => {
  const k = await Troop.up();
  const t = tag();
  const at = async (id: string) => ((await k.api("GET", "/api/sessions")).json as unknown as Array<{ id: string; at: number }>).find((r) => r.id === id)?.at ?? 0;
  await fake.next(t + ": map", { what: "tool", calls: [["todo", { action: "add", items: [{ text: "Map the " + t + " coast" }] }]] });
  await fake.next(t + ": count", { what: "tool", calls: [["todo", { action: "add", items: [{ text: "Count the " + t + " gulls" }] }]] });
  const [map, count] = await k.subagents({ task: t + ": map", name: "map" }, { task: t + ": count", name: "count" });
  await map.status("done");
  await count.status("done");
  expect((await map.page()).todo).toEqual([{ id: 1, text: "Map the " + t + " coast", state: "open", topic: null }]);
  expect((await count.page()).todo).toEqual([{ id: 1, text: "Count the " + t + " gulls", state: "open", topic: null }]);

  const before = await at(count.id);
  const ticked = await k.api("POST", "/api/sessions/" + count.id + "/todo", { action: "update", items: [{ id: 1, state: "done" }] });
  expect(ticked.json.todo).toEqual([{ id: 1, text: "Count the " + t + " gulls", state: "done", topic: null }]);
  expect(await at(count.id)).toBeGreaterThan(before);

  await fake.next(t + ": go on", { what: "tool", calls: [["Bash", { command: gate(t), run_in_background: true }]] });
  await until("its holder ended", () => map.holder() === null);
  expect((await map.say(t + ": go on", t + "-1")).status).toBe(200);
  expect(await sent(t + ": go on")).toContain(inside_json(HEAD + "\n1|open|Map the " + t + " coast\n\n"));
  await until("its command running", () => waiting(t));
  await k.api("POST", "/api/sessions/" + map.id + "/todo", { action: "add", items: [{ text: "Chart the " + t + " reefs" }] });
  expect((await map.say("/compact", t + "-2")).status).toBe(200);
  await until("its context compacted", () => map.logged().some((x) => x.ev.k === "compacted"));
  expect((await map.say(t + ": then", t + "-3")).status).toBe(200);
  expect(await sent(t + ": then")).toContain(inside_json(HEAD + "\n1|open|Map the " + t + " coast\n2|open|Chart the " + t + " reefs"));
  map.open(t);
  await map.status("done");
  expect(map.logged().flatMap(({ ev }) => (ev.k === "heard" ? [String((ev as { id?: string }).id).split("/").at(-1)] : []))).toEqual([t + "-2", t + "-3"]);
});
