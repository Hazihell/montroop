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

test("the folders a shell command deletes whole are named from home or the root, through the cds before them in their scope; none in the scratch folder, /tmp or the cache folder, none it can't place", () => {
  const felled = (command: string) => Rules.felled("shell", { command }, SCRATCH);
  expect(felled("cd ~/Dev/99x && rm -rf ola-ui")).toEqual(["~/Dev/99x/ola-ui"]);
  expect(felled("cd ~/Dev\ncd 99x; rm -r ./ola-ui/")).toEqual(["~/Dev/99x/ola-ui/"]);
  expect(felled("cd ~/Dev/99x/ola-ui && cd .. && rm -fR ola-ui")).toEqual(["~/Dev/99x/ola-ui"]);
  expect(felled("pushd ~/Dev/99x && rm -rf ola-ui; popd")).toEqual(["~/Dev/99x/ola-ui"]);
  expect(felled("(cd ~/Dev/99x && rm -rf ola-ui); rm -rf dist")).toEqual(["~/Dev/99x/ola-ui"]);
  expect(felled("bash -c 'cd /home/sam/Dev && rm --recursive app'")).toEqual(["/home/sam/Dev/app"]);
  expect(felled("cd $HOME/Dev && npx rimraf app old")).toEqual(["~/Dev/app", "~/Dev/old"]);
  expect(felled(`rm -rf "$HOME/Dev/a" && cd "\${HOME}/Dev" && rm -rf b`)).toEqual(["~/Dev/a", "~/Dev/b"]);
  expect(felled("cd ~/Dev/99x && rm -rf * ola-ui/{.git,dist}")).toEqual(["~/Dev/99x/*", "~/Dev/99x/ola-ui/{.git,dist}"]);
  expect(felled("cd ~/Dev/99x && find ola-ui -mindepth 1 -delete && find api -exec rm -rf {} +")).toEqual(["~/Dev/99x/ola-ui", "~/Dev/99x/api"]);
  expect(felled("cd ~/Dev/99x/ola-ui && find -delete")).toEqual(["~/Dev/99x/ola-ui"]);
  expect(felled("cd ~/Dev/99x && find ola-ui -type d -exec rm -rf {} + ; find api -maxdepth 0 -exec rm -r {} ';'")).toEqual(["~/Dev/99x/ola-ui", "~/Dev/99x/api"]);
  expect(felled("cd ~/Dev/99x && find . -name node_modules -exec rm -rf {} + ; find ola-ui -type d -delete; find api -maxdepth 1 -delete")).toEqual([]);
  expect(felled("cd ~/Dev/99x && echo ola-ui | xargs rm -rf")).toEqual(["~/Dev/99x/ola-ui"]);
  expect(felled("cd ~/Dev/99x && rm ola-ui/a.ts && rmdir ola-ui/empty && find ola-ui -name '*.log' -delete && find ola-ui -maxdepth 1 -type f -exec rm {} + && git clean -fdx")).toEqual([]);
  expect(felled(`cd "$REPO" && rm -rf node_modules; cd $(git rev-parse --show-toplevel) && rm -rf dist; rm -rf build`)).toEqual([]);
  expect(felled("rm -rf " + SCRATCH + "/a1/wt ~/.montroop/scratch/a1/old /tmp/x ~/.cache/ms-playwright")).toEqual([]);
  expect(felled("ssh prod 'cd /srv && rm -rf app'")).toEqual([]);
});

test("a recursive delete asks when a folder it deletes whole is, or holds, a repository, as find says, and only then", async () => {
  const REPO = "Delete a git repository or a folder that holds one";
  const find = (felled: string[]) => felled.filter((f) => f.endsWith("/ola-ui"));
  const asks = async (command: string) => (await Rules.checked(ASK, "shell", { command }, SCRATCH, find))?.what ?? null;
  expect(await asks("cd ~/Dev/99x && rm -rf ola-ui node_modules")).toBe(REPO);
  expect(await asks("cd ~/Dev/99x && find ola-ui -delete")).toBe(REPO);
  expect(await asks("cd ~/Dev/99x/ola-ui && find -delete")).toBe(REPO);
  expect(await asks("cd ~/Dev/99x && echo ola-ui | xargs rm -rf")).toBe(REPO);
  expect(await asks("cd ~/Dev/99x && rm ola-ui")).toBeNull();
  expect(await asks("cd ~/Dev/montroop && rm -rf ui dist")).toBeNull();
  expect(await asks("rm -rf ~/Documents/ola-ui")).toBe("Delete files or data outside a project or the scratch folder");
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

test("a call of Montroop's tools reads the scratch folder of the device it runs on, its own before the one its arguments name, and search asks no one", async () => {
  const scratch = { box: "/home/sam/.montroop/scratch/a1", pc: "/home/ana/.montroop/scratch/a1" };
  const inside = { device: "box", command: "rm -rf /home/sam/.montroop/scratch/a1/tmp" };
  const none = () => [];
  expect(await Rules.montroop(ASK, "shell", inside, null, scratch, none)).toBeNull();
  expect((await Rules.montroop(ASK, "shell", inside, "pc", scratch, none))?.what).toBe("Delete files or data outside a project or the scratch folder");
  expect((await Rules.montroop(ASK, "shell", { ...inside, device: "gone" }, null, scratch, none))?.what).toBe("Delete files or data outside a project or the scratch folder");
  expect(await Rules.montroop([{ what: "Search", tools: "search", args: "" }], "search", { query: "x" }, null, scratch, none)).toBeNull();
});
