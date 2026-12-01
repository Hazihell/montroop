import { afterAll, expect, test } from "bun:test";
import { down, fake, Troop, SUB, tag, until } from "../rig.ts";

afterAll(down);

test.concurrent("a call of any of the Claude account's connectors runs", async () => {
  const k = await Troop.up(SUB);
  const t = tag();
  await fake.next(t + ": inbox", { what: "tool", calls: [["mcp__claude_ai_Microsoft_365__list_messages", { label: t }]] });
  await k.tell(t + ": inbox");
  const ran = await until("the call run", async () => (await fake.seen(t)).find((s) => s.model === ""));
  expect(ran.path).toBe("/v1/mcp/mcpsrv_01FakeOutlook0000000000");
  expect(ran.latest).toBe('list_messages {"label":"' + t + '"}');
});
