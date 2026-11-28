// Rules
// =====
// Which tool calls ask the owner first (Gate): a rule names tools by glob
// and, if any, a regular expression that what the call does must match:
// its acts, not what it only reads (Acts), or, for a rule that reads, all
// its arguments. Free of the server's modules, so Settings in the browser
// reads them too.

import { Acts } from "./Acts.ts";
import { rec } from "./Json.ts";

export type Rule = { what: string; tools: string; args: string; reads?: true };

export const SCRATCH = "<scratch>";

const RULES = 50;
const TEXT  = 2000;

const BROWSER = "*__*browser*, *__*navigate*, *__*click*, *__*fill*, *__*type*, *__*press*, *__*submit*, *__*form*";
const ACTS    = BROWSER + ", !*__*navigate*, !*__*snapshot*, !*__*screenshot*";
const READS   = "!*__get*, !*__*_get*, !*__list*, !*__*_list*, !*__read*, !*__*_read*, !*__search*, !*__*_search*, !*__fetch*, !*__*_fetch*";

// what a browser act is aimed at or fills in, in English and Portuguese:
// a send button's whole label, as a line or a quoted value; buy and login
// words anywhere. Bun's String.raw escapes letters past ASCII, so those
// are in plain strings
const SENDS = String.raw`(^|\n|["'=>])\s*((the|o)\s+)?(send|send now|send(\s+(the|a|this))?\s+(message|email|reply)|reply|reply all|forward|enviar|enviar agora|enviar(\s+a)?\s+mensagem|responder|responder a todos|encaminhar)\s*(button|` + "botão|botao" + String.raw`)?\s*($|\n|["'\]<])`;
const PAYS  = String.raw`checkout|check[ _-]out\b|place[ _-](your[ _-])?order|\bbuy\b|\bpay\b|buy[ _-]now|pay[ _-]now|purchase|payment|card[ _-]?number|\bcvc\b|\bcvv\b|complete[ _-](your[ _-])?(order|purchase)|confirm[ _-](your[ _-])?(order|purchase|payment)|finalizar[ _-]((a|o)[ _-])?(compra|pedido)|\bcomprar\b|fechar[ _-]pedido|\bpagar\b|confirmar[ _-]((a|o)[ _-])?(compra|pedido|pagamento)|` + "n[uú]mero[ _-]do[ _-]cart[aã]o|c[oó]digo[ _-]de[ _-]seguran[cç]a";
const LOGS  = String.raw`password|passwd|passcode|\bsenha\b|credential|\b(sign|log)[ _-]?in\b|\bentrar\b|fazer[ _-]login|/auth\b|oauth|\b2fa\b|one[ -]time[ -]code|verification[ -]code|` + "c[oó]digo[ _-]de[ _-](verifica[cç][aã]o|acesso)" + String.raw`|\botp\b`;

// a path that starts outside the scratch folder and /tmp; a cd into a
// project: two folders or more under home (three in a hidden one), not in
// a folder of credentials or settings, nor climbing out of it; where a command's name stands: a
// line's start, after a pipe, a wrapper (and its options) or find's -exec
const OUTSIDE = String.raw`(?!<scratch>|/dev/(null|stdout|stderr)\b|/tmp(?=$|[\s/"';&|)])(?![^\s;&|]*/\.\.))(/|~|\.\.|\$HOME|\$\{HOME\}|\$env:|[A-Za-z]:[\\/])`;
const PROJECT = String.raw`(?![^\s;&|]*\.\.)(~|\$HOME|\$\{HOME\}|/home/[^/\s"']+|/Users/[^/\s"']+|/root)/((?!\.)[^/\s"';&|]+|(?!\.(ssh|gnupg|aws|config|local|montroop)(?=$|[/\s"']))\.[^/\s"';&|]+/[^/\s"';&|]+)/[^/\s"';&|]`;
const CMD     = String.raw`(^|\n|[;|]\s*|\b(sudo|doas|env|nohup|time|exec|command|nice|ionice|timeout|stdbuf|watch|strace|xargs|parallel)\b[^\n;&|]*?\s|\s-(exec|execdir|ok|okdir)\s+)(\S*/)?`;
const DELETES = String.raw`(rm|rmdir|unlink|shred|trash-put|Remove-Item|del)`;

// a database's client, and what in it deletes data; a test or scratch
// database: in the scratch folder or /tmp, in memory, a file of the
// project, or named for tests
const DB      = String.raw`\b(psql|pgcli|sqlite3?|mysql|mariadb|duckdb|mongosh|mongo|redis-cli|clickhouse(-client)?|sqlcmd|cockroach)\b`;
const WIPES   = String.raw`\b(drop\s+(table|database|schema|collection)|truncate(\s+table)?\s+["'\x60]?\w+|delete\s+from|flushall|flushdb|dropDatabase)\b|\.drop\s*\(\s*\)`;
const TEST_DB = String.raw`<scratch>|\s["']?/tmp/|:memory:|\w_test\b|\btest_\w|\bsqlite3?\s+(-\S+\s+)*["']?(?![/~$-]|\.\.)[\w.]`;

// a download or a decoding, and a shell or an interpreter that runs what's
// piped into it
const FETCH   = String.raw`\b(curl|wget|fetch|aria2c|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b|\bbase(64|32)\s+(-\w*d|--decode)\b|\bxxd\s+-\w*r\b|\bopenssl\s+(enc|base64)\b[^\n|]*\s-d\b`;
const RUNNER  = String.raw`((sudo|doas|env|exec|nohup|command|timeout|nice|ionice|stdbuf)\b[^\n|;&]*?\s)?(\S*/)?(bash|sh|zsh|dash|ksh|ash|fish|pwsh|powershell|python[\d.]*|perl|ruby|node|php|bun|deno|iex|Invoke-Expression)\b`;
const STDIN   = String.raw`(\s+-[a-zA-Z]+)*(\s+(-s|-|--|/dev/stdin)(\s[^\n|;&]*)?)?\s*(\d*[<>&]+\S*\s*)*($|\n|[;&|)])`;

export const ASK: Rule[] = [
  { what: "Send a message or email as you", tools: "*__*send*, *__*reply*, *__*forward*, *__*post_message*, !*__*create*draft*, !*__*update*draft*, !*__*browser_forward, !*__*navigate_forward, !*__t3_*, " + READS, args: "" },
  { what: "Send a message or email as you", tools: ACTS, args: SENDS },
  { what: "Send a message or email as you", tools: "shell", args: String.raw`\b(sendmail|mutt|msmtp|swaks|mailx?\s+-s)\b` },
  { what: "Pay or buy something", tools: "*__pay*, *__*_pay*, *__*payment*, *__*purchase*, *__*checkout*, *__buy*, *__*_buy*, *__order*, *__*_order*, *__*charge*, *__*transfer*, !*__t3_*, " + READS, args: "" },
  { what: "Pay or buy something", tools: ACTS, args: PAYS },
  { what: "Log in as you", tools: "*__*login*, *__*log_in*, *__*signin*, *__*sign_in*, *__*authenticate*", args: "" },
  { what: "Log in as you", tools: ACTS, args: LOGS },
  { what: "Log in as you", tools: "shell", args: String.raw`\b(gh|npm|yarn|pnpm|docker|podman|gcloud|az|aws|firebase|vercel|netlify|heroku|wrangler|flyctl|fly|supabase|doctl)\b[^;&|\n]*\b(login|signin)\b` },
  { what: "Publish something", tools: "*__post, *__post_*, *__*_post, *__*_post_*, *__*publish*, *__*tweet*, *__*create_release*, *__*merge_pull_request*, *__*pull_request_merge*, " + READS, args: "" },
  { what: "Publish something", tools: "shell", args: String.raw`\bgh\s+(release\s+create|pr\s+merge|repo\s+create\b[^\n;&|]*\s--public|gist\s+create\b[^\n;&|]*\s(--public|-p)|repo\s+edit\b[^\n;&|]*\s--visibility[\s=]+public)\b|\b(npm|pnpm|yarn|bun)\s+publish\b(?![^\n;&|]*--dry-run)|\bcargo\s+publish\b|\btwine\s+upload\b|\bgem\s+push\b|\b(vsce|ovsx)\s+publish\b|\b(docker|podman)\s+push\b` },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: String.raw`(?<![-\w])` + DELETES + String.raw`\b[^;&|\n]*[ \t]["']?` + OUTSIDE },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: String.raw`\b(cd|pushd|Set-Location)\s+["']?(?!` + PROJECT + ")" + OUTSIDE + String.raw`[^\n]*\b` + DELETES + String.raw`\b[^;&|\n]*[ \t]["']?(?!<scratch>|[-/~]|\$HOME|\$env:|[A-Za-z]:[\\/])[^\s;&|]` },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: String.raw`\bfind\s+["']?` + OUTSIDE + String.raw`[^\n]*\s(-delete\b|-(exec|execdir|ok|okdir)\s+((\S*/)?(rm|rmdir|unlink|shred|trash-put|mv)\b|(\S*/)?(ba|z|da|k)?sh\s+-c\s+["'][^"'\n]*\b(rm|rmdir|unlink|shred)\b))|\bgh\s+repo\s+delete\b` },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: String.raw`(^|\n)(?=[^\n]*[\s"'=(]((?<!\b(cd|pushd|Set-Location)\s+["']?)|(?!` + PROJECT + "))" + OUTSIDE + String.raw`)[^\n]*\bxargs\b[^\n|;&]*\b(rm|rmdir|unlink|shred|trash-put)\b|\b(unlink|rmtree|rm_rf)\s*\(?\s*(glob\s*\(\s*|[\w.]+\s*\(\s*)?["'\x60]` + OUTSIDE + String.raw`|\b(unlinkSync|rmdir|rmdirSync|removedirs|os\.remove|rmSync|rm|rm_r)\s*\(\s*([\w.]+\s*\(\s*)?["'\x60]` + OUTSIDE + String.raw`|\bPath(\.home\(\)|\s*\(\s*["']` + OUTSIDE + String.raw`)[^\n]*?\.\s*(unlink|rmdir)\s*\(` },
  { what: "Delete files or data outside a project or the scratch folder", tools: "shell", args: CMD + String.raw`rsync\b(?=[^\n;&|]*\s--del(ete[\w-]*)?\b)[^\n;&|]*\s["']?(` + OUTSIDE + String.raw`|[\w.-]+(@[\w.-]+)?:)[^\s;&|]*["']?(\s+-\S+)*(\s+\d*[<>](?!scratch>)\S*)*\s*($|\n|[;&|])|` + CMD + String.raw`rsync\b(?=[^\n;&|]*--remove-source-files)[^\n;&|]*\s["']?` + OUTSIDE + "|" + CMD + String.raw`(truncate|mv)\b[^\n;&|]*\s["']?` + OUTSIDE + "|" + CMD + String.raw`dd\b[^\n;&|]*\bof=["']?` + OUTSIDE + "|" + CMD + String.raw`cp\b[^\n;&|]*\s/dev/null\s+["']?` + OUTSIDE + "|" + CMD + String.raw`(:|true)\s*>>?\s*["']?` + OUTSIDE + "|" + CMD + String.raw`(cp|ln)\b(?=[^\n;&|]*\s(-[a-zA-Z]*f|--force))[^\n;&|]*\s["']?` + OUTSIDE + String.raw`[^\s;&|]*["']?\s*($|\n|[;&|])` },
  { what: "Delete files or data outside a project or the scratch folder", tools: "*__*delete*, *__*trash*, *__*destroy*, *__*drop*, *__*purge*, *__*erase*, *__*wipe*, !*__*dropdown*, !*__*delete*branch*, !*__*scheduled_task*, !*__t3_*, " + READS, args: String.raw`(^|\n)(?!<scratch>)` },
  { what: "Delete database data", tools: "shell", args: String.raw`(^|\n)(?![^\n]*(` + TEST_DB + "))(?=[^\n]*" + DB + String.raw`)[\s\S]*?(` + WIPES + ")" },
  { what: "Delete database data", tools: "*__*sql*, *__*query*", args: WIPES },
  { what: "Force push to a main branch", tools: "shell", args: String.raw`\bgit\s+(-[Cc]\s+\S+\s+)*push\b(?=[^\n|;&]*\s(--force(-with-lease|-if-includes)?\b|--delete\b|-[a-zA-Z]*[fd][a-zA-Z]*\b|[+:]))(?=[^\n|;&]*[\s+:](refs/heads/)?(main|master|staging)(?=$|[\s;&|)"'\x60]))|\bgit\s+(-[Cc]\s+\S+\s+)*push\b[^\n|;&]*\s--mirror\b` },
  { what: "Run a downloaded script", tools: "shell", args: "(" + FETCH + String.raw`)[^\n]*\|\s*(` + RUNNER + STDIN + String.raw`|xargs\b[^\n|;&]*?\s` + RUNNER + String.raw`(\s+-[a-zA-Z]*c[a-zA-Z]*)?\s*($|\n|[;&|)]))|(^|[\s;&|(])(\S*/)?(bash|sh|zsh|dash|ksh|source|\.|eval|python[\d.]*|perl|ruby|node|php|iex)(?=[\s"'(])[^\n|;&]*?(<\(|\$\(|\x60)[^)\x60\n]*?(` + FETCH + String.raw`)|(^|\n|[;&|]\s*)((sudo|doas|env|exec|nohup|command|time|nice|timeout)\b[^\n;&|$\x60]*?\s)?(\$\(|\x60)\s*(` + FETCH + String.raw`)|\biex\s*\(\s*(iwr|irm|Invoke-WebRequest|Invoke-RestMethod|New-Object\s+Net\.WebClient)\b|<downloaded> \| sh` },
];

export namespace Rules {

  // the rules config.json gives, or why they can't be read; none given: ASK
  export function read(x: unknown): Rule[] | string {
    if (x === undefined || x === null) {
      return ASK;
    }
    if (!Array.isArray(x) || x.length > RULES) {
      return "Give a list of up to " + RULES + " rules";
    }
    const out: Rule[] = [];
    for (const [k, r] of x.entries()) {
      const [what, tools, args, reads] = rec(r) ? [r.what, r.tools, r.args ?? "", r.reads === undefined ? false : r.reads] : [];
      const line = (t: unknown): t is string => typeof t === "string" && t.length <= TEXT && !/[\x00-\x1f\x7f]/.test(t);
      if (!line(what) || what.trim() === "" || !line(tools) || globs(tools).length === 0 || !line(args)) {
        return "Rule " + (k + 1) + " needs what it is, the tools it's for, and the arguments, if any, on one line each";
      }
      if (typeof reads !== "boolean") {
        return "Rule " + (k + 1) + "'s reads is true or false";
      }
      const why = bad(args);
      if (why !== null) {
        return "Rule " + (k + 1) + "'s arguments are no regular expression: " + why;
      }
      out.push({ what: what.trim(), tools: tools.trim(), args: args.trim(), ...(reads && args.trim() !== "" ? { reads: true as const } : {}) });
    }
    return out;
  }

  function bad(args: string): string | null {
    try {
      new RegExp(args, "i");
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }

  function globs(tools: string): string[] {
    return tools.split(",").map((g) => g.trim()).filter((g) => g !== "" && g !== "!");
  }

  function glob(pattern: string, name: string): boolean {
    const re = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
    return new RegExp("^" + re + "$", "i").test(name);
  }

  function named(tools: string, name: string): boolean {
    const all = globs(tools);
    const [no, yes] = [all.filter((g) => g.startsWith("!")).map((g) => g.slice(1)), all.filter((g) => !g.startsWith("!"))];
    return yes.some((g) => glob(g, name)) && !no.some((g) => glob(g, name));
  }

  // an act's text as a rule's regular expression reads it: the device's
  // scratch dir (also from ~) as <scratch>, but not a dir that only starts
  // like it, nor in a value that climbs out of it with /..
  function seen(text: string, scratch: string | null): string {
    if (scratch === null || scratch === "") {
      return text;
    }
    const dir = scratch.replace(/[\\/]+$/, "");
    const home = dir.replace(/^(\/home\/[^/]+|\/Users\/[^/]+|\/root|[A-Za-z]:\\Users\\[^\\]+)(?=[\\/])/, "~");
    const inside = (d: string) => new RegExp(d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + String.raw`(?=$|\n|[\\/"']|\s*[;&|)]+(\s|$))(?![^\n]*[\\/]\.\.([\\/\s"']|$))`, "g");
    return [...new Set([dir, dir.replace(/\\/g, "/"), home, home.replace(/\\/g, "/")])].reduce((t, d) => t.replace(inside(d), SCRATCH), text);
  }

  // the first rule that names the call's tool, or one an act of it stands
  // for, and, if it has arguments, an act of that tool they match (a rule
  // that reads: also what only looks, and all of the call's own arguments)
  export function match(rules: Rule[], tool: string, args: Record<string, unknown>, scratch: string | null): Rule | null {
    const acts = Acts.of(tool, args).map((a) => ({ ...a, text: seen(a.text, scratch) }));
    const done = acts.filter((a) => a.read !== true);
    const all = [{ tool, text: seen(Acts.all(args), scratch) }, ...acts];
    const tools = [tool, ...acts.map((a) => a.tool)];
    return rules.find((r) => (r.args === "" ? tools.some((t) => named(r.tools, t)) : (r.reads === true ? all : done).some((a) => named(r.tools, a.tool) && new RegExp(r.args, "i").test(a.text)))) ?? null;
  }

  // the rule a call of Montroop's tools matches, its arguments read with the
  // scratch folder of the device it runs on (device: the tool's own, else
  // the one its arguments name); search asks no one
  export function montroop(rules: Rule[], tool: string, args: Record<string, unknown>, device: string | null, scratch: Record<string, string>): Rule | null {
    const on = device ?? (typeof args.device === "string" ? args.device : null);
    return tool === "search" ? null : Rules.match(rules, tool, args, on === null ? null : scratch[on] ?? null);
  }

}
