// Hold
// ====
// `troop hold <dir>`: a holder, a process of its own (a unit the server
// starts, Holders) so the run in it outlives a server restart. Its driver
// (Driver) does the run, until it has nothing left to do, or (a main
// agent's turn, Held) the server's own call does it (AskAI.ask), its
// Montroop tools on an MCP endpoint of the holder's own; the holder tells
// the server everything it does (Wire), parks each call a rule names, and
// each question the run asks the owner, until the server sends the owner's
// answer, has the server run Montroop's tools, and passes on the questions
// the run asks its agent and the messages sent to it. A new worktree is set
// up first (Setup). What it tells is also kept in its log, which the server
// reads what it missed from once the holder is gone.

import * as fs from "node:fs";
import * as net from "node:net";
import * as path from "node:path";
import type { Out } from "./Agent.ts";
import { AskAI, type Ask as Given, type End as Ended, type Img, type Said, type Shared, type Steer } from "./AskAI.ts";
import type { Call, End, Gated, Inbox, Io, Job } from "./Driver.ts";
import { err_why } from "./Err.ts";
import { get, list, rec, str, text_of } from "./Json.ts";
import { Machine, SCRATCH, spec, STR, type Spec as Tool } from "./Machine.ts";
import { Limit, type Limits } from "./Limit.ts";
import { MCP_VERSION, NAME_MOST } from "./Mcp.ts";
import { Providers } from "./Providers.ts";
import { QUESTION, Question, type Answers } from "./Question.ts";
import { Rules, type Rule } from "./Rules.ts";
import { reap } from "./Service.ts";
import { Setup } from "./Setup.ts";
import { VERSION, Wire, type Ask, type Asking, type Calling, type Ev, type Kit, type Outbox, type Scratch, type Told } from "./Wire.ts";

// a main agent's turn (Held): the call as the server would make it (but
// its closures and its tools' endpoint), the tools' notes for its first
// listing, by the prefix its caller puts before their names, and the
// server's per-process state it reads (AskAI.shared, Limit.shared)
type Turn = { ask: Omit<Given, "server" | "steer" | "used" | "repick" | "cached">; notes: Record<string, string[]>; shared: { ai: Shared; limits: Limits } };

// what one holder starts with: the job its provider's driver runs and its
// first message, or a main turn; the rules that ask the owner first and
// the devices' scratch folders they read, the kit of Montroop's tools it's
// offered, the socket it listens on
export type Begin = { rules: Rule[]; scratch: Scratch; tools: Kit[] } & ({ job: Omit<Job, "dir">; prompt: string } | { turn: Turn });
export type Start = Begin & { sock: string };

type Parked = { ask: Ask; done: (g: Gated) => void };

type Sent = { calling: Calling; done: (out: Out) => void };

type Waiting = { q: Asking; done: (answer: string) => void };

// a message for the run, by the id the server sent it with (a main
// turn's: who sent it, and its pictures)
type Item = { id: string; text: string; from: string; imgs: Img[] };

// the messages not yet taken, the driver's wait for the next, closed
type Box = { queue: Item[]; wake: () => void; shut: boolean };

// a holder's state: what it told and the server hasn't acked, the calls
// parked, the calls the server runs till their results come, the
// questions waiting for an answer, the messages the server sent (by id),
// the driver's inbox, the rules that park a call and the devices' scratch
// folders they read, the connection that owns it now, how it tells an
// event; turn: it runs a main turn, which the server may stop or
// wake; repos: the server's answers awaited to which folders on a device
// hold a repository
type Held = {
  out     : Outbox;
  asks    : Map<string, Parked>;
  calls   : Map<string, Sent>;
  waits   : Map<string, Waiting>;
  says    : Set<string>;
  box     : Box;
  rules   : Rule[];
  scratch : Scratch;
  conn    : net.Socket | null;
  emit    : Io["emit"];
  turn    : { stop: () => void; wake: () => void } | null;
  repos   : Map<string, (found: string[]) => void>;
};

// Montroop's tools the holder answers itself, before those the server
// runs: its result is its last reply
export const HOLDS: Tool[] = [spec("ask", "Ask the agent that started you a question, when you can't go on without its answer (a decision, missing information). The call waits for the answer, which can take a while; it comes back as this call's result.", { question: STR }, ["question"])];

// what a question for the owner is parked under (Io.ask)
const ASKED: Rule = { what: "Answer a question", tools: QUESTION, args: "" };

// a gate's wait no one ends: a call of Montroop's waits for its answer
// while the run does
const NEVER = new AbortController().signal;

// how long the server is given to tell which folders on a device hold a
// repository: longer than it gives the device
const REPOS = 8000;

// what a run tells once its first message is the provider's: a new
// session began, or the model answered
const TAKEN = new Set<Ev["k"]>(["began", "text", "tool", "turn"]);

export const START = "start.json";
const LOG = "log.jsonl";

// each log as read so far: the bytes taken in, and what they told
const READ = new Map<string, { at: number; told: Told[] }>();

// how long a holder whose run is over waits for the server to take what
// it has not acked yet; the rest stays in the log
const LINGER = 60e3;

export namespace Hold {

  // what the log holds, oldest first (a line cut short by a crash is
  // skipped); the log only grows, so each read takes in only what came
  // since the last
  export function told(dir: string): Told[] {
    const file = path.join(dir, LOG);
    let kept = READ.get(file) ?? { at: 0, told: [] };
    let fd: number | null = null;
    try {
      fd = fs.openSync(file, "r");
      const size = fs.fstatSync(fd).size;
      kept = size < kept.at ? { at: 0, told: [] } : kept;
      const buf = Buffer.alloc(size - kept.at);
      fs.readSync(fd, buf, 0, buf.length, kept.at);
      const whole = buf.lastIndexOf(10) + 1;
      if (whole > 0 || kept.at === 0) {
        kept = { at: kept.at + whole, told: [...kept.told, ...lines(buf.subarray(0, whole).toString("utf8"))] };
        READ.set(file, kept);
      }
    } catch {
    } finally {
      if (fd !== null) {
        fs.closeSync(fd);
      }
    }
    return kept.told;
  }

  // a log no longer read
  export function forget(dir: string): void {
    READ.delete(path.join(dir, LOG));
  }

  function lines(text: string): Told[] {
    return text.split("\n").flatMap((line) => {
      try {
        const t: unknown = JSON.parse(line);
        return rec(t) && typeof t.seq === "number" && rec(t.ev) ? [t as Told] : [];
      } catch {
        return [];
      }
    });
  }

  // a message from a connection: a hello takes the holder over (closing
  // the one it had) and gets a welcome, then what isn't acked yet; the
  // rest counts only from the connection that owns it
  function got(h: Held, msg: Record<string, unknown>, s: net.Socket): void {
    if (msg.$ === "hello") {
      if (h.conn !== null && h.conn !== s) {
        h.conn.destroy();
      }
      h.conn = s;
      ruled(h, msg);
      Wire.ack(h.out, Number(msg.ack) || 0);
      Wire.send(s, { $: "welcome", v: VERSION, seq: h.out.seq, asks: [...h.asks.values()].map((a) => a.ask), questions: [...h.waits.values()].map((w) => w.q) });
      h.out.kept.forEach((t) => Wire.send(s, { $: "ev", ...t }));
      h.calls.forEach((c) => Wire.send(s, { $: "call", ...c.calling }));
    } else if (s !== h.conn) {
      return;
    } else if (msg.$ === "ack") {
      Wire.ack(h.out, Number(msg.seq) || 0);
    } else if (msg.$ === "rules") {
      ruled(h, msg);
    } else if (msg.$ === "poke") {
      Limit.resume();
    } else if (msg.$ === "result" && typeof msg.id === "string") {
      const sent = h.calls.get(msg.id);
      h.calls.delete(msg.id);
      Wire.send(s, { $: "took", id: msg.id });
      sent?.done(Wire.out(msg.out));
    } else if (msg.$ === "repos" && typeof msg.id === "string") {
      h.repos.get(msg.id)?.(list(msg.found).filter((p) => typeof p === "string"));
    } else if (msg.$ === "answer") {
      answer(h, String(msg.id), msg.ok === true, str(msg.note) ?? "", Question.answers(msg.answers) ?? {});
    } else if (msg.$ === "say" && typeof msg.id === "string" && typeof msg.text === "string" && !h.says.has(msg.id) && !h.box.shut) {
      h.says.add(msg.id);
      const [first] = h.waits.values();
      if (h.turn !== null) {
        // a main turn's message is heard when its call takes it (turn)
        put(h.box, { id: msg.id, text: msg.text, from: str(msg.from) ?? "", imgs: Wire.out({ imgs: msg.imgs }).imgs ?? [] });
        return;
      }
      if (msg.answer !== true || first === undefined) {
        put(h.box, { id: msg.id, text: msg.text, from: "", imgs: [] });
      } else {
        h.waits.delete(first.q.id);
        h.emit({ k: "replied", id: first.q.id });
        first.done(msg.text);
      }
      h.emit({ k: "heard", id: msg.id });
    } else if (msg.$ === "stop") {
      h.turn?.stop();
    } else if (msg.$ === "wake") {
      h.turn?.wake();
    }
  }

  // the rules and scratch folders a hello or a change gives, each kept as
  // it was if not given
  function ruled(h: Held, msg: Record<string, unknown>): void {
    h.rules = Array.isArray(msg.rules) ? (msg.rules as Rule[]) : h.rules;
    h.scratch = rec(msg.scratch) ? Object.fromEntries(Object.entries(msg.scratch).filter((e): e is [string, string] => typeof e[1] === "string")) : h.scratch;
  }

  function put(box: Box, item: Item): void {
    box.queue.push(item);
    box.wake();
  }

  function inbox(box: Box): Inbox {
    return {
      pending : () => box.queue.length > 0,
      next    : async () => {
        while (box.queue.length === 0 && !box.shut) {
          await new Promise<void>((ok) => (box.wake = ok));
        }
        return box.queue.shift()?.text ?? null;
      },
      close   : () => {
        box.shut = true;
        box.wake();
      },
    };
  }

  // of the folders a call deletes whole, those that are, or hold, a
  // repository: here, or on the device named, as the server has it find
  // them; none when it can't tell in time, or no server is linked to ask
  function find(h: Held, device: string | null, felled: string[]): string[] | Promise<string[]> {
    if (device === null) {
      return Machine.repos(felled);
    }
    if (h.conn === null || h.conn.destroyed) {
      return [];
    }
    const id = crypto.randomUUID();
    return new Promise((ok) => {
      const done = (found: string[]) => {
        clearTimeout(timer);
        h.repos.delete(id);
        ok(found);
      };
      const timer = setTimeout(() => done([]), REPOS);
      h.repos.set(id, done);
      Wire.send(h.conn, { $: "repos", id, device, paths: felled });
    });
  }

  // a call parked under the rule it matched (null: none, it runs) till
  // the owner answers it, or the driver drops it; the card shows the tool
  // as shown
  function gate(h: Held, rule: Rule | null, call: Call, stop: AbortSignal, shown = call.native): Promise<Gated> {
    if (rule === null) {
      return Promise.resolve({ ok: true, note: "" });
    }
    return new Promise((ok) => {
      const ask: Ask = { id: call.id, tool: shown, input: call.input, what: rule.what };
      const off = () => {
        if (h.asks.delete(call.id)) {
          h.emit({ k: "dropped", id: call.id });
          ok({ ok: false, note: "Stopped." });
        }
      };
      h.asks.set(call.id, { ask, done: (g) => (stop.removeEventListener("abort", off), ok(g)) });
      stop.addEventListener("abort", off, { once: true });
      h.emit({ k: "ask", ...ask });
    });
  }

  // the owner's answer to a parked call (to a question: their answers);
  // one it already had, or for a call no longer parked, does nothing
  function answer(h: Held, id: string, ok: boolean, note: string, answers: Answers): void {
    const parked = h.asks.get(id);
    if (parked === undefined) {
      return;
    }
    h.asks.delete(id);
    h.emit({ k: "answered", id, ok });
    if (h.turn !== null) {
      // a main turn's words, as the server's own gate says them (Tools.gated)
      parked.done(ok ? { ok, note: note === "" ? "" : "The user approved this with a note: “" + note + "”" } : { ok, note: "The user denied this (" + parked.ask.what.toLowerCase() + ")" + (note === "" ? "." : ": “" + note + "”") + " Don't do it another way; if it's still needed, ask them." });
      return;
    }
    const said = note === "" ? "." : ": “" + note + "”.";
    if (parked.ask.tool === QUESTION) {
      parked.done(ok ? { ok, note: "", answers } : { ok, note: "The user dismissed the question without answering it" + said + " Go on as best you can without the answer; if you can't, say so when you finish." });
      return;
    }
    parked.done(ok ? { ok, note: note === "" ? "" : "The user approved this with a note: “" + note + "”" } : { ok, note: "The user denied this (" + parked.ask.what.toLowerCase() + ")" + said + " Don't do it another way; if it's still needed, say so when you finish." });
  }

  // one of Montroop's tools: the holder's own answered here; the server's
  // gated as the in-server endpoint gates them (by Montroop's name, reading
  // the scratch folder of the device it runs on), then sent to the server,
  // and again after each hello till its result comes; stop: a main turn's
  // call no longer waited for drops its card
  async function call(h: Held, kit: Kit[], c: Call, stop = NEVER): Promise<Out> {
    if (c.tool === "ask" && h.turn === null) {
      return { text: "The answer: " + await ask(h, text_of(c.args.question)), fail: false };
    }
    const tool = kit.find((t) => t.name === c.tool);
    if (tool === undefined) {
      return { text: "No tool " + c.tool + ".", fail: true };
    }
    const said = await gate(h, await Rules.montroop(h.rules, c.tool, c.args, tool.device, h.scratch, (on, felled) => find(h, on, felled)), c, stop, c.tool);
    if (!said.ok) {
      return { text: said.note, fail: true };
    }
    const out = await new Promise<Out>((done) => {
      const calling: Calling = { id: c.id, tool: c.tool, input: c.args };
      h.calls.set(c.id, { calling, done });
      Wire.send(h.conn, { $: "call", ...calling });
    });
    return said.note === "" ? out : { ...out, text: out.text + "\n\n(" + said.note + ")" };
  }

  // a question for the run's agent, answered by the next message the
  // server sends as an answer
  function ask(h: Held, text: string): Promise<string> {
    const id = crypto.randomUUID();
    return new Promise<string>((done) => {
      h.waits.set(id, { q: { id, text }, done });
      h.emit({ k: "question", id, text });
    });
  }

  // a main turn (Held): the server's own call, run here on what the
  // server gave it, its tools on the holder's endpoint; the messages that
  // come in steer it, each heard as it takes them; its events go to the
  // server whole, its text as it comes outside the outbox; what it changed
  // of the per-process state goes back on a fallback and at its end
  async function turn(h: Held, t: Turn, kit: Kit[]): Promise<Ended> {
    AskAI.share(t.shared.ai, true);
    Limit.share(t.shared.limits, true);
    const mcp = endpoint(h, kit, t.notes);
    const steer: Steer = {
      pending : () => h.box.queue.length > 0,
      take    : () => {
        const got = h.box.queue.splice(0);
        got.forEach((x) => h.emit({ k: "heard", id: x.id }));
        return Promise.resolve(got.map((x): Said => ({ text: x.text, from: x.from, imgs: x.imgs })));
      },
      taken   : [],
    };
    const shared = () => h.emit({ k: "shared", ai: AskAI.changed(), limits: Limit.changed() });
    const call = AskAI.ask({ ...t.ask, server: mcp.url, steer, cached: (line, tokens) => h.emit({ k: "used", tokens, line }) }, (ev) => {
      if (ev.$ === "Delta") {
        Wire.send(h.conn, { $: "live", ev });
        return;
      }
      h.emit({ k: "event", ev });
      if (ev.$ === "Run") {
        shared();
      }
    });
    h.turn = { stop: call.stop, wake: call.wake };
    try {
      const end = await call.done;
      shared();
      return end;
    } finally {
      mcp.stop();
    }
  }

  // Montroop's tools for a main turn's call, as the server's endpoint
  // answers them (Tools.answer) but with each call run through the holder
  // (call), and a call of Claude Code's own asked about at the holder's
  // gate (gate); notes: the first listing that asks for notes gets them,
  // and the server counts them told
  function endpoint(h: Held, kit: Kit[], notes: Record<string, string[]>): { url: string; stop: () => void } {
    const key = crypto.randomUUID();
    let told = false;
    const said = (prefix: string): string[] => {
      if (told) {
        return [];
      }
      told = true;
      h.emit({ k: "listed", prefix });
      return notes[prefix] ?? [];
    };
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, fetch: async (req) => {
      const url = new URL(req.url);
      if (url.pathname !== "/" + key + "/") {
        return new Response(null, { status: 404 });
      }
      if (req.method !== "POST") {
        return new Response(null, { status: 405 });
      }
      const msg: unknown = await req.json().catch(() => ({}));
      const [rpc, method, params] = [get(msg, "id"), get(msg, "method"), get(msg, "params")];
      if (rpc === undefined) {
        return new Response(null, { status: 202 });
      }
      const no = { error: { code: -32601, message: "no method " + String(method) } };
      const out = await answered(h, kit, crypto.randomUUID(), String(method), rec(params) ? params : {}, url.searchParams.get("prefix") ?? "", req.signal, said).then(
        (result) => (result === null ? no : { result }),
        (err: unknown) => ({ error: { code: -32603, message: err_why(err) } }),
      );
      return Response.json({ jsonrpc: "2.0", id: rpc, ...out });
    } });
    return { url: "http://127.0.0.1:" + String(server.port) + "/" + key + "/", stop: () => void server.stop(true) };
  }

  async function answered(h: Held, kit: Kit[], id: string, method: string, params: Record<string, unknown>, prefix: string, signal: AbortSignal, notes: (prefix: string) => string[]): Promise<object | null> {
    switch (method) {
      case "initialize": {
        return { protocolVersion: params.protocolVersion ?? MCP_VERSION, capabilities: { tools: {} }, serverInfo: { name: "montroop", version: "1" } };
      }
      case "tools/list": {
        const list = kit.filter((t) => t.name.length <= NAME_MOST - prefix.length).map(Wire.listed);
        return params.notes === true ? { tools: list, notes: notes(prefix) } : { tools: list };
      }
      case "tools/call": {
        const name = String(params.name);
        const args = rec(params.arguments) ? params.arguments : {};
        return Wire.content(await call(h, kit, { id, tool: name, args, native: name, input: args }, signal));
      }
      case "gate": {
        const name = String(params.name);
        const args = rec(params.arguments) ? params.arguments : {};
        const said = await gate(h, await Rules.montroop(h.rules, name, args, null, h.scratch, (on, felled) => find(h, on, felled)), { id, tool: name, args, native: name, input: args }, signal, name);
        return { ok: said.ok, text: said.ok && said.note !== "" ? "(" + said.note + ")" : said.note };
      }
      case "ping": {
        return {};
      }
    }
    return null;
  }

  export async function main(dir: string): Promise<void> {
    const start = JSON.parse(fs.readFileSync(path.join(dir, START), "utf8")) as Start;
    const file = path.join(dir, LOG);
    const log = fs.openSync(file, "a");
    // a holder killed mid-line left it unended: the next line starts anew
    const size = fs.fstatSync(log).size;
    if (size > 0 && fs.readFileSync(file).at(size - 1) !== 0x0a) {
      fs.writeSync(log, "\n");
    }
    const first: Item[] = "job" in start ? [{ id: "", text: start.prompt, from: "", imgs: [] }] : [];
    const h: Held = { out: Wire.outbox(Hold.told(dir).at(-1)?.seq ?? 0), asks: new Map(), calls: new Map(), waits: new Map(), says: new Set(), box: { queue: first, wake: () => {}, shut: false }, rules: start.rules, scratch: start.scratch, conn: null, emit: () => {}, turn: "turn" in start ? { stop: () => {}, wake: () => {} } : null, repos: new Map() };
    h.emit = (ev) => {
      if (TAKEN.has(ev.k)) {
        Setup.taken(dir);
      }
      const told = Wire.push(h.out, ev, Date.now());
      fs.writeSync(log, JSON.stringify(told) + "\n");
      Wire.send(h.conn, { $: "ev", ...told });
    };

    fs.rmSync(start.sock, { force: true });
    const server = net.createServer((s) => {
      s.setEncoding("utf8");
      s.on("data", Wire.lines((msg) => got(h, msg, s)));
      s.on("error", () => {});
      s.on("close", () => {
        if (h.conn === s) {
          h.conn = null;
        }
      });
    });
    await new Promise<void>((ok) => server.listen(start.sock, ok));

    let end: End | Ended;
    if ("turn" in start) {
      try {
        end = await turn(h, start.turn, start.tools);
      } catch (err) {
        end = { ok: false, text: err_why(err) };
      }
    } else {
      const failed = await Setup.run(dir, h.emit);
      if (failed !== "" && h.box.queue[0] !== undefined) {
        h.box.queue[0].text = failed + "\n\n" + h.box.queue[0].text;
      }
      const job: Job = { ...start.job, dir, tools: [...HOLDS, ...start.tools] };
      const driver = Providers.driver(job);
      // the provider's own tools work on this computer: its scratch folder
      // is the one the rules read their arguments with
      const scratch = Machine.home(SCRATCH);
      const own = (call: Call) => Rules.checked(h.rules, call.tool, call.args, scratch, Machine.repos);
      const parks = (call: Call) => Rules.match(h.rules, call.tool, call.args, scratch) !== null || Rules.felled(call.tool, call.args, scratch).length > 0;
      const io: Io = { emit: h.emit, inbox: inbox(h.box), parks, gate: async (call, stop) => gate(h, await own(call), call, stop), ask: (call, stop) => gate(h, ASKED, call, stop), call: (c) => call(h, start.tools, c) };
      try {
        end = typeof driver === "string" ? { ok: false, text: driver } : await driver(job, io);
      } catch (err) {
        end = { ok: false, text: err_why(err) };
      }
    }
    h.box.shut = true;
    h.box.wake();
    h.emit({ k: "end", ...end });
    for (const at = Date.now(); h.out.kept.length > 0 && Date.now() - at < LINGER; ) {
      await Bun.sleep(200);
    }
    server.close();
    fs.rmSync(start.sock, { force: true });
    fs.closeSync(log);
    reap();
    process.exit(0);
  }

}
