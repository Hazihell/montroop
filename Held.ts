// Held
// ====
// A main agent's turn in a holder of its own (Hold, Holders), so a server
// restart or deploy doesn't cut it. Each call of the turn (Run) is one
// holder, which runs the server's own call on what the server gives it
// (AskAI.ask: its fallbacks, wires and limits, as in the server), its
// Montroop tools run here once each. What the call tells comes back as the
// server's own events, which the chat logs as ever; an event is acked only
// once the memory has what it made, and a memory message made from one is
// known by a key, so a replay after a restart logs nothing twice. A
// message that comes in while the call works goes to the holder, and is
// logged when the call takes it. The chat keeps its holder in held.json,
// so a server that starts while it runs takes the turn over; a holder
// gone before its end leaves the turn to be started again.

import * as fs from "node:fs";
import * as path from "node:path";
import type { Out } from "./Agent.ts";
import { AskAI, type Ask, type Call, type End, type Event, type Said } from "./AskAI.ts";
import { err_why } from "./Err.ts";
import { Gate, type Asked } from "./Gate.ts";
import { Hold, START } from "./Hold.ts";
import { Holders, type Holder } from "./Holders.ts";
import { parse, rec } from "./Json.ts";
import { Limit } from "./Limit.ts";
import { Question } from "./Question.ts";
import { Tools } from "./Tools.ts";
import { Wire, type Ask as Parked, type Told, type ToHold } from "./Wire.ts";

// what a chat lends its held calls: its id, name and memory folder, its
// tools; count, its memory's messages now; begin: a call's memory messages
// from from on are known by their keys (end: no longer); queued, the
// messages waiting, each with its act (one given to a message with none);
// hear, the one with act logged, taken by the call; idle, whether the
// memory has all the chat took in; used, the tokens of a request of the
// model's
export type Port = {
  id     : string;
  name   : string;
  dir    : string;
  tools  : Tools;
  count  : () => number;
  begin  : (from: number) => void;
  end    : () => void;
  queued : () => Array<{ act: string; said: Said }>;
  hear   : (act: string) => Promise<void>;
  idle   : () => boolean;
  used   : (model: string, tokens: number) => void;
};

// a chat's held call as held.json keeps it: its holder, the last event
// acked, the memory's count as it started, its model, and whether the user
// stopped it
type Kept = { holder: Holder; ack: number; from: number; model: string; stopped: boolean };

// a held call in this server: its chat, record and events' sink; done
// once ended; the last event taken in; the messages sent it and not yet
// heard, by act; the owner's answers it hasn't taken, by parked call; the
// cards of its parked calls; the calls of Montroop's tools it sent, with
// their results once in (null: running here; kept from a server before:
// started there, no result); the chain its events are taken in on; the
// timer that halts it once stopped; when held.json was last written; what
// counts its tools' notes told, once its holder gave them for a prefix (a
// server before this one counted them, or not)
type Doing = {
  port    : Port;
  rec     : Kept;
  on      : (ev: Event) => void;
  done    : (end: End) => void;
  ended   : boolean;
  last    : number;
  says    : Map<string, ToHold>;
  answers : Map<string, ToHold>;
  cards   : Map<string, AbortController>;
  calls   : Map<string, { out: Out | null; stop: AbortController | null }>;
  chain   : Promise<void>;
  halt    : Timer | null;
  saved   : number;
  count   : (prefix: string) => void;
};

const FILE = "held.json";
const CALLS = "calls.jsonl";

// a held call's holder: its id names its chat
const ID = "turn-";

// how long a stopped call's holder has to end before it's halted
const STOPPING = 10e3;

// how often, at most, held.json is written as the ack moves (a replay
// from an older ack logs nothing twice)
const SAVE = 1000;

// the cards' asker (the owner told of a new card)
const HOOKS = { asked: (_: Asked) => {} };

const DOING = new Map<string, Doing>();

// the calls made held, so the server's exit leaves them to their holders
const MADE = new WeakSet<Call>();

export namespace Held {

  // at the server's start, before any chat opens
  export function boot(tools: Tools, asked: (a: Asked) => void): void {
    HOOKS.asked = asked;
    Holders.boot({
      mine    : (id) => id.startsWith(ID),
      acks    : true,
      held    : (id) => {
        const t = DOING.get(id);
        return t === undefined ? null : { holder: t.rec.holder, ack: t.rec.ack };
      },
      told    : (id, told) => {
        const t = DOING.get(id);
        if (t !== undefined) {
          t.chain = t.chain.then(() => take(t, told)).catch((err: unknown) => console.error("troop: " + t.port.name + "'s held call: " + err_why(err)));
        }
        return () => {};
      },
      welcome : (id) => {
        const t = DOING.get(id);
        const stop: ToHold[] = t?.rec.stopped === true ? [{ $: "stop" }] : [];
        [...stop, ...(t?.says.values() ?? []), ...(t?.answers.values() ?? [])].forEach((msg) => Holders.send(id, msg));
      },
      gone    : (id) => {
        const t = DOING.get(id);
        if (t !== undefined) {
          t.chain = t.chain.then(() => gone(t));
        }
      },
      call    : (id, c, tool, input) => {
        const t = DOING.get(id);
        if (t !== undefined) {
          call(t, tools, c, tool, input);
        }
      },
      took    : (id, c) => {
        const t = DOING.get(id);
        if (t?.calls.get(c)?.out !== null) {
          t?.calls.delete(c);
        }
      },
      live    : (id, ev) => {
        const t = DOING.get(id);
        if (t !== undefined && !t.ended) {
          t.on(ev);
        }
      },
      scratch : () => Tools.scratch(tools),
      rules   : (id) => Gate.rules({ agent: DOING.get(id)?.port.id ?? "", script: "" }),
      repos   : (device, paths) => Tools.repos(tools, device, paths),
    });
  }

  // whether a call is a held one
  export function is(call: Call | null): boolean {
    return call !== null && MADE.has(call);
  }

  // a held call, as AskAI.ask makes one in the server
  export function asker(port: Port): (ask: Ask, on: (ev: Event) => void) => Call {
    return (ask, on) => {
      const n = Date.now();
      const holder = Holders.named(ID + port.id + "-" + n, path.join(port.dir, "held", String(n)), n);
      const { t, call } = doing(port, { holder, ack: 0, from: port.count(), model: ask.model, stopped: false }, on, new Map());
      void launch(t, ask).catch((err: unknown) => {
        finish(t, { ok: false, text: err_why(err) });
        drop(t);
      });
      return call;
    };
  }

  // the call a server before this one left running for the chat, if any,
  // to take over (Run.adopt): made gives it its events' sink, links to its
  // holder (or, gone, takes in its log), and stops it if the user stopped
  // it. A holder of the chat's that no call owns is stopped
  export function adopt(port: Port): { made: (on: (ev: Event) => void) => Call; stopped: boolean } | null {
    const kept = read(port.dir);
    tidy(port, kept?.holder.dir ?? null);
    if (kept === null) {
      return null;
    }
    const made = (on: (ev: Event) => void): Call => {
      const { t, call } = doing(port, kept, on, calls_of(kept.holder.dir));
      DOING.set(kept.holder.id, t);
      port.begin(kept.from);
      arm_parked(t);
      for (const [id, c] of t.calls) {
        if (c.out === null) {
          const input = calls_input(kept.holder.dir, id);
          if (input !== null) {
            Tools.adopt(port.tools, port.id, input.tool, input.input, id);
          }
        }
      }
      Holders.adopt(kept.holder.id);
      return call;
    };
    return { made, stopped: kept.stopped };
  }

  function doing(port: Port, rec: Kept, on: (ev: Event) => void, calls: Doing["calls"]): { t: Doing; call: Call } {
    const { promise, resolve } = Promise.withResolvers<End>();
    const t: Doing = { port, rec, on, done: resolve, ended: false, last: 0, says: new Map(), answers: new Map(), cards: new Map(), calls, chain: Promise.resolve(), halt: null, saved: 0, count: () => {} };
    const call: Call = { wake: () => wake(t), stop: () => stop(t), done: promise };
    MADE.add(call);
    return { t, call };
  }

  async function launch(t: Doing, ask: Ask): Promise<void> {
    const port = t.port;
    const { kit, notes } = await Tools.turn_kit(port.tools, port.id);
    t.count = (prefix) => notes[prefix]?.count();
    if (t.ended || t.rec.stopped) {
      finish(t, { ok: false, text: "stopped" });
      return;
    }
    const holder = t.rec.holder;
    fs.mkdirSync(holder.dir, { recursive: true, mode: 0o700 });
    DOING.set(holder.id, t);
    save(t);
    port.begin(t.rec.from);
    const { steer: _steer, used: _used, repick: _repick, server: _server, cached: _cached, ...plain } = ask;
    const why = Holders.launch(holder, "Montroop turn of " + port.name, { rules: Gate.rules({ agent: port.id, script: "" }), scratch: Tools.scratch(port.tools), tools: kit, turn: { ask: plain, notes: Object.fromEntries(Object.entries(notes).map(([prefix, n]) => [prefix, n.notes])), shared: { ai: AskAI.shared(), limits: Limit.shared() } } });
    if (why !== null) {
      finish(t, { ok: false, text: "its holder didn't start: " + why });
      drop(t);
      return;
    }
    wake(t);
  }

  // an event of the holder's, taken in once, in order; acked as far as the
  // memory has all the chat took in
  async function take(t: Doing, told: Told): Promise<void> {
    if (told.seq <= t.last || t.ended) {
      return;
    }
    t.last = told.seq;
    const ev = told.ev;
    if (ev.k === "event") {
      t.on(ev.ev.$ === "Entry" || ev.ev.$ === "Run" ? { ...ev.ev, key: "e" + told.seq } : ev.ev);
    } else if (ev.k === "heard") {
      t.says.delete(ev.id);
      await t.port.hear(ev.id);
    } else if (ev.k === "used") {
      if (ev.line !== undefined) {
        console.error(ev.line);
      }
      t.port.used(t.rec.model, ev.tokens);
    } else if (ev.k === "shared") {
      AskAI.share(ev.ai, false);
      Limit.share(ev.limits, false);
    } else if (ev.k === "listed") {
      t.count(ev.prefix);
      t.count = () => {};
    } else if (ev.k === "ask") {
      arm(t, ev);
    } else if (ev.k === "answered" || ev.k === "dropped") {
      t.answers.delete(ev.id);
      t.cards.get(ev.id)?.abort();
    } else if (ev.k === "end") {
      const { k: _k, ...end } = ev;
      finish(t, end);
      return;
    }
    if (t.port.idle() && told.seq > t.rec.ack) {
      t.rec.ack = told.seq;
      Holders.ack(t.rec.holder.id, told.seq);
      if (Date.now() - t.saved > SAVE) {
        save(t);
      }
    }
  }

  // the holder gone (its log taken in): a call it didn't end is to be
  // made again, by its chat (End.gone)
  function gone(t: Doing): void {
    finish(t, { ok: false, text: "its holder ended before the call did", gone: true });
    drop(t);
  }

  // a call over, its holder ended or halted: forgotten, its folder removed
  function drop(t: Doing): void {
    const holder = t.rec.holder;
    DOING.delete(holder.id);
    Holders.forget(holder);
    fs.rmSync(holder.dir, { recursive: true, force: true });
  }

  // the call's end: its cards taken down, its calls here stopped, all it
  // told acked, its record dropped
  function finish(t: Doing, end: End): void {
    if (t.ended) {
      return;
    }
    t.ended = true;
    clearTimeout(t.halt ?? undefined);
    t.cards.forEach((c) => c.abort());
    t.calls.forEach((c) => c.stop?.abort());
    Holders.ack(t.rec.holder.id, t.last);
    fs.rmSync(path.join(t.port.dir, FILE), { force: true });
    t.port.end();
    t.done(end);
  }

  // the messages waiting sent to the holder, each once (again after each
  // link, till heard), and its wait for a busy service woken
  function wake(t: Doing): void {
    if (t.ended) {
      return;
    }
    for (const { act, said } of t.port.queued()) {
      if (!t.says.has(act)) {
        const msg: ToHold = { $: "say", id: act, text: said.text, from: said.from, imgs: said.imgs, answer: false };
        t.says.set(act, msg);
        Holders.send(t.rec.holder.id, msg);
      }
    }
    Holders.send(t.rec.holder.id, { $: "wake" });
  }

  // the user's stop: the holder stops the call, which tells what it had
  // said so far cut off, and ends; one that doesn't end in time is halted
  function stop(t: Doing): void {
    if (t.ended || t.halt !== null) {
      return;
    }
    t.rec.stopped = true;
    // one not launched yet ends as it would have launched (launch)
    if (!DOING.has(t.rec.holder.id)) {
      return;
    }
    save(t);
    t.calls.forEach((c) => c.stop?.abort());
    Holders.send(t.rec.holder.id, { $: "stop" });
    const halted = () => {
      Holders.stop(t.rec.holder);
      finish(t, { ok: false, text: "stopped" });
      drop(t);
    };
    t.halt = setTimeout(() => {
      t.chain = t.chain.then(halted);
    }, STOPPING);
    if (!Holders.alive(t.rec.holder)) {
      t.chain = t.chain.then(halted);
    }
  }

  // a parked call shown as the owner's card in the chat; the answer goes
  // to the holder, and again after each link till it took it
  function arm(t: Doing, ask: Parked): void {
    if (t.cards.has(ask.id) || t.ended) {
      return;
    }
    const stop = new AbortController();
    t.cards.set(ask.id, stop);
    void Gate.wait(t.port.tools.gate, t.port.id, "", ask.tool, ask.input, ask.what, stop.signal, HOOKS.asked).then((said) => {
      t.cards.delete(ask.id);
      if (said !== null) {
        const msg: ToHold = { $: "answer", id: ask.id, ok: said.ok, note: said.note, answers: Question.answers(said.answers) ?? {} };
        t.answers.set(ask.id, msg);
        Holders.send(t.rec.holder.id, msg);
      }
    });
  }

  // the cards of the calls the holder's log has parked and not answered,
  // waiting again, so an answer given at once finds them
  function arm_parked(t: Doing): void {
    const open = new Map<string, Parked>();
    for (const { ev } of Hold.told(t.rec.holder.dir)) {
      if (ev.k === "ask") {
        open.set(ev.id, ev);
      } else if (ev.k === "answered" || ev.k === "dropped") {
        open.delete(ev.id);
      }
    }
    open.forEach((ask) => arm(t, ask));
  }

  // a call of Montroop's tools the holder sent, run once: its result sent
  // as soon as it's in, and again each time the holder tells the call again
  // till it took it; one a server before this one started runs again as
  // Tools.held_call says
  function call(t: Doing, tools: Tools, c: string, tool: string, input: Record<string, unknown>): void {
    const kept = t.calls.get(c);
    if (kept?.out !== null && kept !== undefined) {
      Holders.send(t.rec.holder.id, { $: "result", id: c, out: kept.out });
      return;
    }
    if (kept?.stop !== null && kept !== undefined) {
      return;
    }
    // a stopped call's holder runs no more of them (Run.stop in the server)
    if (t.rec.stopped) {
      Holders.send(t.rec.holder.id, { $: "result", id: c, out: { text: "Stopped.", fail: true } });
      return;
    }
    // a call that can't be noted isn't run, so a restart can't run it twice
    if (kept === undefined) {
      try {
        fs.appendFileSync(path.join(t.rec.holder.dir, CALLS), JSON.stringify({ id: c, tool, input }) + "\n");
      } catch (err) {
        Holders.send(t.rec.holder.id, { $: "result", id: c, out: { text: "Not run: the call couldn't be noted (" + err_why(err) + ").", fail: true } });
        return;
      }
    }
    const stop = new AbortController();
    t.calls.set(c, { out: null, stop });
    void Tools.held_call(tools, t.port.id, tool, input, c, kept !== undefined, stop.signal, true).catch((err: unknown) => ({ text: err_why(err), fail: true })).then((out) => {
      t.calls.set(c, { out, stop: null });
      if (!t.ended) {
        Holders.send(t.rec.holder.id, { $: "result", id: c, out });
        try {
          fs.appendFileSync(path.join(t.rec.holder.dir, CALLS), JSON.stringify({ id: c, out }) + "\n");
        } catch (err) {
          console.error("troop: held call " + c + ": its result wasn't noted: " + err_why(err));
        }
      }
    });
  }

  // the calls a server before this one was sent: each with its result, or
  // none (started there, cut by its end)
  function calls_of(dir: string): Doing["calls"] {
    const out: Doing["calls"] = new Map();
    for (const x of lines(dir)) {
      if (typeof x.id === "string") {
        out.set(x.id, { out: x.out === undefined ? null : Wire.out(x.out), stop: null });
      }
    }
    return out;
  }

  function calls_input(dir: string, id: string): { tool: string; input: Record<string, unknown> } | null {
    const x = lines(dir).find((l) => l.id === id && typeof l.tool === "string");
    return x === undefined ? null : { tool: String(x.tool), input: rec(x.input) ? x.input : {} };
  }

  function lines(dir: string): Array<Record<string, unknown>> {
    let text = "";
    try {
      text = fs.readFileSync(path.join(dir, CALLS), "utf8");
    } catch {}
    return text.split("\n").flatMap((line) => {
      const x = parse(line);
      return rec(x) ? [x] : [];
    });
  }

  function save(t: Doing): void {
    t.saved = Date.now();
    const file = path.join(t.port.dir, FILE);
    fs.writeFileSync(file + ".new", JSON.stringify(t.rec) + "\n");
    fs.renameSync(file + ".new", file);
  }

  function read(dir: string): Kept | null {
    try {
      const x = parse(fs.readFileSync(path.join(dir, FILE), "utf8"));
      return rec(x) && rec(x.holder) && typeof x.ack === "number" && typeof x.from === "number" ? (x as Kept) : null;
    } catch {
      return null;
    }
  }

  // the chat's holders' folders but keep's: a holder still running in one
  // is stopped (no call owns it), and the folder removed once it has ended
  function tidy(port: Port, keep: string | null): void {
    const top = path.join(port.dir, "held");
    for (const n of fs.existsSync(top) ? fs.readdirSync(top) : []) {
      const dir = path.join(top, n);
      if (dir === keep || !fs.existsSync(path.join(dir, START))) {
        continue;
      }
      const holder = Holders.named(ID + port.id + "-" + n, dir, Number(n));
      if (Holders.alive(holder)) {
        Holders.stop(holder);
      } else {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }

}
