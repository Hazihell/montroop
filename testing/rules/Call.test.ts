import { expect, test } from "bun:test";
import { call_gist, call_parse } from "../../Call.ts";

test("a subagent call reads in one line as what it does to whom: a start as its first task's brief, under the names it starts", () => {
  const start = call_parse("mcp__montroop__subagent " + JSON.stringify({ action: "start", tasks: [{ task: "Build the parser.\nThen test it.", name: "builder", memory: false }, { task: "Review it.", name: "reviewer" }] }));
  expect([start.name, start.head, call_gist(start)]).toEqual(["subagent", "start builder, reviewer", "Build the parser."]);
  const send = call_parse("subagent " + JSON.stringify({ action: "send", name: "builder", text: "Go on.", request: "r-1" }));
  expect([send.head, call_gist(send)]).toEqual(["send builder", "Go on."]);
  expect(call_gist(call_parse("subagent " + JSON.stringify({ action: "stop", name: "builder", why: "done" })))).toBe("stop builder \"done\"");
});
