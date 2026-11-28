import { afterAll, expect, test } from "bun:test";
import { chat, down, fake, procs, SUB, tag, Troop, until } from "../rig.ts";

afterAll(down);

// the chat's messages from the one that starts with first on
async function since(k: Troop, first: string): Promise<Array<{ kind: string; text: string }>> {
  const all = await chat(k);
  return all.slice(all.findIndex((m) => m.text.startsWith(first)));
}

// the holders of the server's main turns running now
function turns(k: Troop): number[] {
  return procs().filter((p) => p.cmd.includes(" hold " + k.dir + "/agents/")).map((p) => p.pid);
}

for (const [name, more] of [["api", {}], ["claude code", SUB]] as const) {
  test.concurrent(name + ": a held turn's paced tool calls go on through a server killed mid-turn: each in memory once, in order", async () => {
    const k = await Troop.up({ held: "*", ...more });
    const t = tag();
    await fake.next(t + ": go", { what: "tool", calls: [["date", { id: 0 }], ["schedules", {}], ["date", { id: 1 }]], pace: 1500 });
    await k.tell(t + ": go");
    await until("its holder", () => turns(k).length === 1);
    await Bun.sleep(700);
    await k.kill();
    await Bun.sleep(1500);
    await k.start();
    await k.login();

    await until("its reply", async () => (await since(k, t + ": go")).some((m) => m.kind === "reply"), 25000);
    const got = (await since(k, t + ": go")).map((m) => [m.kind, m.text.split("\n")[0].replace(/^mcp__montroop__/, "")]);
    expect(got.filter(([kind]) => kind !== "note")).toEqual([["user", t + ": go"], ["tool", 'date {"id":0}'], ["tool", "schedules {}"], ["tool", 'date {"id":1}'], ["reply", "ok"]]);
    expect(got.filter(([kind]) => kind === "note")).toEqual([]);
    await until("its holder gone", () => turns(k).length === 0);
  }, 60e3);
}
