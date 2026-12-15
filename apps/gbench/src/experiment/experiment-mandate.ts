// The mandate's file (D2, D10): JSON from a file or stdin, its six fields checked, `involve` read into its closed union
// (D15). What a mandate says is rendered here too, as the human reads it.
import type {
	InvolveMode,
	InvolveTrigger,
	Mandate,
	MandateCheck,
} from "@graph-bench/contracts";
import { involveWordsOf } from "@graph-bench/contracts";
import { moneyText } from "../lib/money-text";
import { namedByText } from "../lib/named-by-text";
import { plural } from "../lib/plural";
import { INVOLVE_DEFAULT } from "./consts";

/** A mandate refused: the field at fault and why. */
interface MandateRefusal {
	refused: string;
}

const TRIGGER_WORDS = ["keep", "out-of-mandate", "against-good"] as const;

function triggerOf(word: string): InvolveTrigger | undefined {
	const budget = /^budget\s+(0?\.\d+|1(?:\.0+)?)$/.exec(word);
	if (budget) return { trigger: "budget", share: Number(budget[1]) };
	return (TRIGGER_WORDS as readonly string[]).includes(word)
		? ({ trigger: word } as InvolveTrigger)
		: undefined;
}

/** `together`, `at-end`, `every <n> rounds`, `every $<x>`, `on [<triggers>]` (D10, D15). */
function involveOf(typed: string): InvolveMode | undefined {
	const words = typed.trim().replace(/\s+/g, " ");
	if (words === "together") return { mode: "together" };
	if (words === "at-end") return { mode: "at-end" };
	const rounds = /^every (\d+) rounds?$/.exec(words);
	if (rounds && Number(rounds[1]) > 0)
		return { mode: "every rounds", rounds: Number(rounds[1]) };
	const dollars = /^every \$(\d+(?:\.\d+)?|\.\d+)$/.exec(words);
	if (dollars && Number(dollars[1]) > 0)
		return { mode: "every dollars", dollars: Number(dollars[1]) };
	const on = /^on \[(.*)\]$/.exec(words);
	if (!on) return undefined;
	const triggers = (on[1] ?? "")
		.split(",")
		.map((word) => word.trim())
		.filter(Boolean)
		.map(triggerOf);
	if (triggers.length === 0 || triggers.some((each) => each === undefined))
		return undefined;
	return { mode: "on", triggers: triggers as InvolveTrigger[] };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const refusal = (refused: string): MandateRefusal => ({ refused });

function peersOf(value: unknown): Mandate["peers"] | MandateRefusal {
	if (value === undefined) return [];
	if (!Array.isArray(value))
		return refusal("peers: a list of { name, looks_for }");
	const peers: Mandate["peers"] = [];
	for (const peer of value) {
		if (
			!isRecord(peer) ||
			typeof peer.name !== "string" ||
			!/^[\w-]+$/.test(peer.name) ||
			typeof peer.looks_for !== "string"
		)
			return refusal("peers: each one { name, looks_for }, its name one word");
		if (peer.name === "human")
			return refusal("peers: human is the person you work for, not a peer");
		peers.push({ name: peer.name, looksFor: peer.looks_for });
	}
	return peers;
}

const CHECKS_FORM =
	'good: a sentence, or 2 or more of { name, asks }, graded by a judge, at most 5, and { name, passes_when, by: "script" }, at most 5, each name its own';
const EACH_MOST = 5;

/** `good` as a rubric (ideas-and-judge#1265). */
function checksOf(value: unknown[]): MandateCheck[] | MandateRefusal {
	const checks = value.flatMap((check): MandateCheck[] =>
		isRecord(check) &&
		typeof check.name === "string" &&
		/^[\w-]+( [\w-]+)*$/.test(check.name) &&
		typeof (check.asks ?? check.passes_when) === "string" &&
		String(check.asks ?? check.passes_when).trim() &&
		(check.by === undefined || check.by === "judge" || check.by === "script")
			? [
					{
						name: check.name,
						passesWhen: String(check.asks ?? check.passes_when).trim(),
						by: check.by ?? "judge",
					},
				]
			: [],
	);
	const names = new Set(checks.map((check) => check.name));
	const ofJudge = checks.filter((check) => check.by === "judge").length;
	return value.length >= 2 &&
		names.size === value.length &&
		Math.max(ofJudge, checks.length - ofJudge) <= EACH_MOST
		? checks
		: refusal(CHECKS_FORM);
}

/** The project's own instructions to the judge, kept whole: what was agreed is what every judge is told. */
function judgeOf(
	path: unknown,
	readFile: (path: string) => string,
): Mandate["judge"] | MandateRefusal {
	if (path === undefined) return undefined;
	if (typeof path !== "string" || !path.trim())
		return refusal("judge: the path of a text file");
	try {
		const text = readFile(path);
		return { name: namedByText(path, text), text };
	} catch {
		return refusal(`judge: ${path} cannot be read`);
	}
}

/** What good means, of a mandate's file or of one that holds a rubric alone. */
function goodOf(
	{ good, judge: path }: Record<string, unknown>,
	readFile: (path: string) => string,
): Pick<Mandate, "good" | "checks" | "judge"> | MandateRefusal {
	const checks = Array.isArray(good) ? checksOf(good) : undefined;
	if (checks && "refused" in checks) return checks;
	const said = checks
		? checks.map((check) => `${check.name}: ${check.passesWhen}`).join("; ")
		: good;
	if (typeof said !== "string" || !said.trim())
		return refusal("good: missing, what a good reply holds");
	const judge = judgeOf(path, readFile);
	if (judge && "refused" in judge) return judge;
	return {
		good: said.trim(),
		...(checks ? { checks } : {}),
		...(judge ? { judge } : {}),
	};
}

/** `--rubric <file>`: `{ good: [ … ], judge? }` as in a mandate, or the list alone. */
export function rubricOf(
	text: string,
	readFile: (path: string) => string,
): ReturnType<typeof goodOf> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return refusal("the file is not JSON");
	}
	const file = Array.isArray(parsed) ? { good: parsed } : parsed;
	return isRecord(file) && Array.isArray(file.good)
		? goodOf(file, readFile)
		: refusal(CHECKS_FORM);
}

/** The mandate's file read for the question the command line gives (D10): refused naming the field at fault. */
export function mandateOf(
	question: string,
	text: string,
	readFile: (path: string) => string,
): Mandate | MandateRefusal {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return refusal("the mandate is not JSON");
	}
	if (!isRecord(parsed)) return refusal("the mandate is not a JSON object");
	if (
		parsed.question !== undefined &&
		String(parsed.question).trim() !== question
	)
		return refusal("question: the file's differs from the command line's");
	const good = goodOf(parsed, readFile);
	if ("refused" in good) return good;
	const read = parsed.read;
	if (
		!Array.isArray(read) ||
		read.length === 0 ||
		read.some((path) => typeof path !== "string" || !path.trim())
	)
		return refusal("read: missing, the reply paths to read, a list");
	if (typeof parsed.budget !== "number" || !(parsed.budget > 0))
		return refusal("budget: missing, dollars above 0");
	const typedInvolve =
		parsed.involve === undefined ? INVOLVE_DEFAULT : parsed.involve;
	const involve =
		typeof typedInvolve === "string" ? involveOf(typedInvolve) : undefined;
	if (!involve)
		return refusal(
			"involve: one of together, at-end, every <n> rounds, every $<x>, on [keep, out-of-mandate, against-good, budget <share>]",
		);
	const peers = peersOf(parsed.peers);
	if ("refused" in peers) return peers;
	return {
		question,
		...good,
		read: read as string[],
		budget: parsed.budget,
		involve,
		peers,
	};
}

export const JUDGE_WHOLE = "; whole: gbench show '@exp' --all";

/** The judge's instructions, how long, and what of them is new: the human agrees to them as to the criteria. */
export function judgeWords(
	{ judge }: Pick<Mandate, "judge">,
	before?: Pick<Mandate, "judge">,
): string {
	const old = before?.judge;
	if (!judge) return old ? `none, ${old.name} dropped` : "none";
	const lacking = (one: string, other: string) =>
		one.split("\n").filter((line) => !other.split("\n").includes(line)).length;
	const lines =
		old && lacking(judge.text, old.text) + lacking(old.text, judge.text);
	const changed = lines ? `, changed, ${plural(lines, "line")}` : ", as it is";
	return `${judge.name}, ${judge.text.length.toLocaleString("en-US")} characters${old ? changed : before ? ", new" : ""}`;
}

/** The mandate as the human reads it. */
export function mandateLines(mandate: Mandate): string[] {
	return [
		`question: ${mandate.question}`,
		...(mandate.checks
			? [
					"good:",
					...mandate.checks.map(
						(check) =>
							`  ${check.name}: ${check.passesWhen} (${check.by === "script" ? "a script" : "the judge"})`,
					),
				]
			: [`good: ${mandate.good}`]),
		...(mandate.judge ? [`judge: ${judgeWords(mandate)}${JUDGE_WHOLE}`] : []),
		`read: ${mandate.read.join(", ")}`,
		`budget: ${moneyText(mandate.budget)} for the question`,
		`involve: ${involveWordsOf(mandate.involve)}`,
		`peers: ${mandate.peers.length ? mandate.peers.map((peer) => `${peer.name} (${peer.looksFor})`).join("; ") : "none"}`,
	];
}
