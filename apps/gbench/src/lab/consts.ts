/** What the stream does not carry, written in its file or key until the agent fills it (call-labs#D2, #D12). */
export const MISSING_IN_STREAM = "missing: not in the stream";
/** What a captured request that did not set a part says in its file (capture-hook#D9): the part was not sent. */
export const MISSING_IN_REQUEST = "missing: not in the request";
/** What a lab from a call the hook did not see says of itself, by the call's kind (field-019#D4, US4). */
export const LAB_FROM_STREAM =
	"assembled from the stream: format, tools, params not recorded (marked missing in their files)";
export const LAB_FROM_STATE = "rebuilt from state: no request recorded";
/** What follows either, only when the server's capture is off now (field-019#D3). */
export const CAPTURE_FOR_EXACT_LAB =
	"gbench capture on and run again for an exact lab";
/** What an outside run's state does not carry (call-labs#D24). */
export const MISSING_IN_STATE = "missing: not in state";
/** The baseline's free tries, unchanged, with no budget (call-labs#D19). */
export const FREE_TRIES = 3;
/** `--n`: its default and most (call-labs#D17). */
export const TRIES_DEFAULT = 3;
export const TRIES_MOST = 20;
/** What `show tag:` prints without `--max`: under what an agent's shell shows of a command. */
export const TAG_SHOWN_TOKENS = 6_000;
/** How often `--missing` looks whether sends that are not its batch's have ended. */
export const IN_FLIGHT_LOOK_MS = 50;
/** `resend` answers within this long; its tries go on past it (call-labs#D17, PD33). */
export const RESEND_BOUND_MS = 90_000;
/** `anthropic-version` per the call's language (call-labs#D10, #1124). */
export const ANTHROPIC_VERSION_OF = { python: "2023-06-01", js: "2026-10-21" };
/** What an ask's placeholder `tool_result` says (call-labs#D21). */
export const ASKED_INSTEAD = "not run: asked instead";
/** A body key the API requires: a part still missing there refuses the send (call-labs#D18). */
export const REQUIRED_KEYS = ["model", "max_tokens"];
/** A lab written new without a call: the price table's newest Haiku and its answer's bound (call-labs#D24, D37). */
export const NEW_LAB_MODEL = "claude-haiku-5-5";
export const NEW_LAB_MAX_TOKENS = 1024;
/** What `lab --new` says of the defaults it wrote, `model …, max_tokens …` (D37, D38). */
export const newLabDefaultsLine = (defaulted: string[]): string =>
	`defaults: ${defaulted.join(", ")}: change them in params.json`;
/** The user file a lab written new sends, refused while empty (D38). */
export const NEW_LAB_USER_FILE = "messages[0].content[0].user.md";
/** Its system file: left out of the body while empty (D38). */
export const NEW_LAB_SYSTEM_FILE = "system[0].system.md";
/** What a required key still missing is set to by the refusal's next: (D37). */
export const REQUIRED_FILLS: Record<string, string | number> = {
	model: NEW_LAB_MODEL,
	max_tokens: NEW_LAB_MAX_TOKENS,
};
/** The top-level keys that are not parameters (call-labs#D12). */
export const BLOCK_KEYS = ["system", "messages"];
/** The bench's own files in a lab's folder, beside its blocks' (call-labs#D12). */
export const PARAMS_FILE = "params.json";
export const TOOLS_FILE = "tools.json";
export const FORMAT_FILE = "format.json";
/** The lab's own records in its folder (call-labs §5). */
export const LAB_DIR = ".lab";
/** A reply's first line, in a variant's tries. */
export const FIRST_LINE_CHARS = 100;
/** What the lab says of a call rebuilt from its decoded messages (call-labs#D34). */
export const DECODED_LOSSES =
	"rebuilt from the decoded messages: string forms, thinking signatures, is_error and caller not kept; run the graph again for an exact lab";
/** What a resend refused for a missing key says to do (key-per-send#1251): the key comes from the shell that sends. */
export const KEY_HINT =
	"hint: set GBENCH_ANTHROPIC_API_KEY in this shell, then run the same command";
/** What a lab written new says of its budget: its empty baseline is never sent, so it has no free samples (D19, D38). */
export const NEW_LAB_NO_FREE_TRIES =
	"needed: a lab written new has no original context, no free samples";
/** The records folder's copies, where a capped `--up-to` points `--out` (fixes#D9, PD85). */
export const COPIES_DIR = "copies";
/** The diff lines a variant's brief shows inline (fixes#D9). */
export const BRIEF_DIFF_LINES = 12;

/** A version's words, as long as a list shows them whole. */
export const WHY_MOST = 60;
