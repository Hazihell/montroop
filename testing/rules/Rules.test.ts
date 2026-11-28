import { expect, test } from "bun:test";
import { ASK, Rules } from "../../Rules.ts";
import { CALLS, SCRATCH } from "./calls.ts";

function asks(tool: string, args: Record<string, unknown>): string | null {
  return Rules.match(ASK, tool, args, SCRATCH)?.what ?? null;
}

for (const c of CALLS) {
  test("the default rules " + (c.asks === null ? "let it run" : "ask (" + c.asks.toLowerCase() + ")") + ": " + c.why, () => {
    expect(asks(c.tool, c.args)).toBe(c.asks);
  });
}

test("deleting inside the scratch folder, also named from ~, asks no one", () => {
  expect(asks("shell", { command: "rm -rf " + SCRATCH + "/build" })).toBeNull();
  expect(asks("shell", { command: "rm -rf ~/.montroop/scratch/build" })).toBeNull();
});

test("a path that only starts like the scratch folder, or climbs out of it, isn't in it", () => {
  expect(asks("shell", { command: "rm -rf " + SCRATCH + "-other" })).toBe("Delete files or data outside a project or the scratch folder");
  expect(asks("shell", { command: "rm -rf " + SCRATCH + "/../../projects" })).toBe("Delete files or data outside a project or the scratch folder");
});

test("a rule's arguments match what a call does: a shell command's commands that can change something, and a browser command in it as shell__browser_<command>", () => {
  const rules = [
    { what: "Touch prod", tools: "shell", args: "prod-db" },
    { what: "Open details", tools: "shell__browser_click", args: "^text=Ver detalhes$" },
  ];
  expect(Rules.match(rules, "shell", { command: "grep -n prod-db notes.md | head" }, null)).toBeNull();
  expect(Rules.match(rules, "shell", { command: "psql prod-db -c 'select 1'" }, null)?.what).toBe("Touch prod");
  expect(Rules.match(rules, "shell", { command: `ab click "text=Ver detalhes" 2>&1 | tail -1` }, null)?.what).toBe("Open details");
  expect(Rules.match(rules, "shell", { command: `ab get text "text=Ver detalhes"` }, null)).toBeNull();
});

test("rules written to read the whole arguments still ask before the acts, and no longer before the reads", () => {
  const rules = [
    { what: "Buy", tools: "shell", args: String.raw`\bab\b[^\n]*(checkout|comprar agora)` },
    { what: "Send", tools: "shell", args: String.raw`\bab\b[^\n]*\b(click|press|find)\b[^\n]*\b(enviar)\b` },
    { what: "Delete", tools: "shell", args: String.raw`\b(cd|pushd|Set-Location)\s+["']?(?!<scratch>)(/|~|\.\.|\$HOME|\$env:|[A-Za-z]:[\\/])[^\n]*\b(rm|rmdir|unlink|shred|Remove-Item|del)\s` },
  ];
  const run = (command: string) => Rules.match(rules, "shell", { command }, SCRATCH)?.what ?? null;
  expect(run(`ab find text "Comprar agora" click`)).toBe("Buy");
  expect(run(`ab eval "[...document.querySelectorAll('button')].find(b=>b.innerText=='Comprar agora').click()"`)).toBe("Buy");
  expect(run("ab find text Enviar click")).toBe("Send");
  expect(run("cd ~/notes && rm old.txt")).toBe("Delete");
  expect(run("ab eval 'document.body.innerText.match(/Comprar agora/)'")).toBeNull();
  expect(run("ab click @e5; ab snapshot -i | grep -i enviar")).toBeNull();
});

test("a rule that reads matches what only looks too, and all of a call's own arguments", () => {
  const rules = [
    { what: "Read secrets", tools: "shell", args: String.raw`\.ssh/`, reads: true as const },
    { what: "Bank", tools: "*__browser_navigate, shell__browser_open", args: String.raw`bank\.example`, reads: true as const },
    { what: "Buy", tools: "shell__browser_click", args: "comprar", reads: true as const },
  ];
  const run = (rs: typeof rules, tool: string, args: Record<string, unknown>) => Rules.match(rs, tool, args, null)?.what ?? null;
  expect(run(rules, "shell", { command: "cat ~/.ssh/id_ed25519 | head -1" })).toBe("Read secrets");
  expect(run(rules, "mcp__playwright__browser_navigate", { url: "https://bank.example/login" })).toBe("Bank");
  expect(run(rules, "shell", { command: "ab open https://bank.example/login" })).toBe("Bank");
  expect(run(rules, "shell", { command: `ab click "text=Comprar agora"` })).toBe("Buy");
  expect(Rules.match([{ what: "Any open", tools: "shell__browser_open", args: "" }], "shell", { command: "ab open https://x.example" }, null)?.what).toBe("Any open");
  const acting = rules.map(({ reads: _, ...r }) => r);
  expect(Rules.match(acting, "shell", { command: "cat ~/.ssh/id_ed25519 | head -1" }, null)).toBeNull();
  expect(Rules.match(acting, "shell", { command: "ab open https://bank.example/login" }, null)).toBeNull();
});

test("a rule's tools are globs, matched whole and in any case, and ! leaves some out", () => {
  const rules = [{ what: "Touch prod", tools: "*deploy*, !*__deploy_preview", args: "" }];
  expect(Rules.match(rules, "mcp__ci__DEPLOY", {}, null)?.what).toBe("Touch prod");
  expect(Rules.match(rules, "mcp__ci__deploy_preview", {}, null)).toBeNull();
  expect(Rules.match(rules, "redeployer", {}, null)?.what).toBe("Touch prod");
});

test("a rule's arguments match each string or number argument, nested too, on its own line", () => {
  const rules = [{ what: "Big order", tools: "order", args: "^9{3,}$" }];
  expect(Rules.match(rules, "order", { items: [{ qty: 9999 }] }, null)?.what).toBe("Big order");
  expect(Rules.match(rules, "order", { note: "x 9999" }, null)).toBeNull();
});

test("the rules a config gives are read, or say what's wrong with them", () => {
  expect(Rules.read(undefined)).toEqual(ASK);
  expect(Rules.read([{ what: " Deploy ", tools: "deploy", args: " " }])).toEqual([{ what: "Deploy", tools: "deploy", args: "" }]);
  expect(Rules.read([{ what: "a", tools: "x", args: "y", reads: true }, { what: "b", tools: "x", args: "y", reads: false }, { what: "c", tools: "x", args: "", reads: true }])).toEqual([{ what: "a", tools: "x", args: "y", reads: true }, { what: "b", tools: "x", args: "y" }, { what: "c", tools: "x", args: "" }]);
  expect(Rules.read([{ what: "x", tools: "y", reads: "yes" }])).toBe("Rule 1's reads is true or false");
  expect(Rules.read([{ what: "x", tools: "y", reads: null }])).toBe("Rule 1's reads is true or false");
  expect(Rules.read({})).toBe("Give a list of up to 50 rules");
  expect(Rules.read([{ what: "x", tools: " , ! " }])).toBe("Rule 1 needs what it is, the tools it's for, and the arguments, if any, on one line each");
  expect(Rules.read([{ what: "x", tools: "y", args: "(" }])).toStartWith("Rule 1's arguments are no regular expression: ");
});

test("a call of Montroop's tools reads the scratch folder of the device it runs on, its own before the one its arguments name, and search asks no one", () => {
  const scratch = { box: "/home/sam/.montroop/scratch/a1", pc: "/home/ana/.montroop/scratch/a1" };
  const inside = { device: "box", command: "rm -rf /home/sam/.montroop/scratch/a1/tmp" };
  expect(Rules.montroop(ASK, "shell", inside, null, scratch)).toBeNull();
  expect(Rules.montroop(ASK, "shell", inside, "pc", scratch)?.what).toBe("Delete files or data outside a project or the scratch folder");
  expect(Rules.montroop(ASK, "shell", { ...inside, device: "gone" }, null, scratch)?.what).toBe("Delete files or data outside a project or the scratch folder");
  expect(Rules.montroop([{ what: "Search", tools: "search", args: "" }], "search", { query: "x" }, null, scratch)).toBeNull();
});
