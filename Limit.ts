import { AGAIN, type Ask, type Event, type Vendor } from "./AskAI.ts";
import { TRIES } from "./Agent.ts";
import { ChatGPT } from "./ChatGPT.ts";
import { Machine } from "./Machine.ts";
import { limit_note } from "./View.ts";

export type Limit = {
  ask    : Ask;
  on     : (ev: Event) => void;
  signal : AbortSignal;
  n      : number;
  poke   : () => void;
};

export type Off = { why: string; say: string; until?: number; limits: number };

// the accounts known limited, each till when (null: lifted)
export type Limits = Array<[string, number | null]>;

const LONG  = 60e3;
export const LIMIT = 1800e3;

const POLL = 300e3;

const LIMITS = new Map<string, number>();

// what this process changed in LIMITS since it was given them, if it
// keeps track (a holder's; null: lifted)
const MOVED: { on: boolean; limits: Map<string, number | null> } = { on: false, limits: new Map() };

const PARKED = new Set<{ vendor: Vendor; poke: () => void }>();

const USAGE: Partial<Record<Vendor, () => Promise<boolean | null>>> = { "openai-sub": () => ChatGPT.clear() };
const POLLS = new Map<Vendor, Timer>();

export namespace Limit {

  export function make(ask: Ask, on: (ev: Event) => void, signal: AbortSignal): Limit {
    return { ask, on, signal, n: ask.limits ?? 0, poke: () => {} };
  }

  export async function hit(l: Limit, told: number | null, acted: boolean, why: string): Promise<Off | null> {
    const { ms, known } = Limit.wait_for(told, l.n, l.ask.patient ? AGAIN : LIMIT);
    if (ends(l.ask, acted, ms)) {
      return off(why, told, l.ask, l.n);
    }
    await park(l, ms, known);
    return null;
  }

  export async function guard(l: Limit, key: string, acted: boolean): Promise<Off | null> {
    for (let until = under([key]); until !== null && !l.signal.aborted; until = under([key])) {
      const ms = until - Date.now();
      if (ends(l.ask, acted, ms)) {
        return off("usage limit", until, l.ask, l.n);
      }
      await park(l, ms, true);
    }
    return null;
  }

  export function wait_for(told: number | null, n: number, pace: number, now = Date.now()): { ms: number; known: boolean } {
    const back = Math.min(2 ** n * 1e3, pace);
    const left = told === null ? 0 : told - now;
    const ms = Math.min(2 ** 31 - 1, left <= 0 ? back : n < TRIES ? left : Math.max(left, back));
    return { ms, known: left > 0 && ms === left };
  }

  function ends(ask: { fallback?: boolean; repick?: unknown; no_wait?: boolean }, acted: boolean, ms: number): boolean {
    return ms >= LONG && (ask.no_wait === true || ((ask.fallback === true || ask.repick !== undefined) && !acted));
  }

  function off(why: string, until: number | null, ask: { vendor: Vendor }, n: number): Off {
    const say = limit_note(ask.vendor, "resets", until);
    return { why: why + "; " + say, say, until: until ?? undefined, limits: n };
  }

  async function park(l: Limit, ms: number, known: boolean): Promise<void> {
    const wake = new AbortController();
    l.poke = () => wake.abort();
    const parked = ms >= LONG;
    const vendor = l.ask.vendor;
    if (parked) {
      l.on({ $: "Limit", limit: { until: Date.now() + ms, known, vendor } });
    }
    if (!parked) {
      Limit.busy(l.on, ms);
    }
    try {
      await Limit.wait(vendor, ms, AbortSignal.any([l.signal, wake.signal]));
    } finally {
      l.poke = () => {};
      if (parked) {
        l.on({ $: "Limit", limit: null });
      }
    }
  }

  export function busy(on: (ev: Event) => void, ms: number): void {
    on({ $: "Entry", kind: "mind", text: "The AI service is busy: asking again in " + Math.ceil(ms / 1e3) + " s." });
  }

  export async function wait(vendor: Vendor, ms: number, signal: AbortSignal): Promise<void> {
    const wake = new AbortController();
    const me = { vendor, poke: () => wake.abort() };
    PARKED.add(me);
    poll_soon(vendor);
    try {
      await Machine.nap(ms, AbortSignal.any([signal, wake.signal]));
    } finally {
      PARKED.delete(me);
      poll_off(vendor);
    }
  }

  export function note(key: string, until: number | null): void {
    if (until !== null && until > Date.now()) {
      LIMITS.set(key, until);
    } else {
      LIMITS.delete(key);
    }
    if (MOVED.on) {
      MOVED.limits.set(key, LIMITS.get(key) ?? null);
    }
  }

  // the accounts known limited, till when, for a holder to start with
  export function shared(): Limits {
    return [...LIMITS];
  }

  // what another process knew or changed, taken in; track: this one keeps
  // track of its own changes from now on (changed)
  export function share(limits: Limits, track: boolean): void {
    for (const [key, until] of limits) {
      if (until === null) {
        LIMITS.delete(key);
      } else {
        LIMITS.set(key, until);
      }
    }
    MOVED.on ||= track;
  }

  export function changed(): Limits {
    return [...MOVED.limits];
  }

  function under(keys: string[]): number | null {
    const now = Date.now();
    const told = keys.map((k) => LIMITS.get(k) ?? 0).filter((until) => until > now);
    return told.length > 0 ? Math.max(...told) : null;
  }

  export function resume(vendor?: Vendor): number {
    const woken = [...PARKED].filter((p) => vendor === undefined || p.vendor === vendor);
    woken.forEach((p) => p.poke());
    return woken.length;
  }

  function poll_soon(vendor: Vendor): void {
    if (USAGE[vendor] === undefined || POLLS.has(vendor)) {
      return;
    }
    const timer = setTimeout(() => {
      POLLS.delete(vendor);
      void poll(vendor);
    }, POLL);
    timer.unref?.();
    POLLS.set(vendor, timer);
  }

  function poll_off(vendor: Vendor): void {
    if (![...PARKED].some((p) => p.vendor === vendor)) {
      clearTimeout(POLLS.get(vendor));
      POLLS.delete(vendor);
    }
  }

  async function poll(vendor: Vendor): Promise<boolean> {
    if (![...PARKED].some((p) => p.vendor === vendor)) {
      return false;
    }
    const clear = await (USAGE[vendor]?.() ?? Promise.resolve(null)).catch(() => null);
    if (clear === true) {
      Limit.resume(vendor);
    } else if ([...PARKED].some((p) => p.vendor === vendor)) {
      poll_soon(vendor);
    }
    return clear === true;
  }

}
