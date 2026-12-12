// The mandate's file (D2, D10): JSON from a file or stdin, its six fields checked, `involve` read into its closed union
// (D15). What a mandate says is rendered here too, as the person reads it.
import type {
	InvolveMode,
	InvolveTrigger,
	Mandate,
	MandateCheck,
} from "@graph-bench/contracts";
import { involveWordsOf } from "@graph-bench/contracts";
import { moneyText } from "../lib/money-text";
import { INVOLVE_DEFAULT } from "./consts";

/** A mandate refused: the field at fault and why. */
export interface MandateRefusal {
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
export function involveOf(typed: string): InvolveMode | undefined {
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
		peers.push({ name: peer.name, looksFor: peer.looks_for });
	}
	return peers;
}

const CHECKS_FORM =
	"good: a sentence, or 2 to 5 checks { name, passes_when, by? }, each name one word and its own, by judge or script";

/** `good` as a rubric (ideas-and-judge#1265). */
function checksOf(value: unknown[]): MandateCheck[] | MandateRefusal {
	const checks = value.flatMap((check): MandateCheck[] =>
		isRecord(check) &&
		typeof check.name === "string" &&
		/^[\w-]+$/.test(check.name) &&
		typeof check.passes_when === "string" &&
		check.passes_when.trim() &&
		(check.by === undefined || check.by === "judge" || check.by === "script")
			? [
					{
						name: check.name,
						passesWhen: check.passes_when.trim(),
						by: check.by ?? "judge",
					},
				]
			: [],
	);
	const names = new Set(checks.map((check) => check.name));
	return value.length >= 2 && value.length <= 5 && names.size === value.length
		? checks
		: refusal(CHECKS_FORM);
}

/** The mandate's file read for the question the command line gives (D10): refused naming the field at fault. */
export function mandateOf(
	question: string,
	text: string,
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
	const checks = Array.isArray(parsed.good) ? checksOf(parsed.good) : undefined;
	if (checks && "refused" in checks) return checks;
	const good = checks
		? checks.map((check) => `${check.name}: ${check.passesWhen}`).join("; ")
		: parsed.good;
	if (typeof good !== "string" || !good.trim())
		return refusal("good: missing, what a good reply holds");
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
		good: good.trim(),
		...(checks ? { checks } : {}),
		read: read as string[],
		budget: parsed.budget,
		involve,
		peers,
	};
}

/** The mandate as the person reads it. */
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
		`read: ${mandate.read.join(", ")}`,
		`budget: ${moneyText(mandate.budget)} for the question`,
		`involve: ${involveWordsOf(mandate.involve)}`,
		`peers: ${mandate.peers.length ? mandate.peers.map((peer) => `${peer.name} (${peer.looksFor})`).join("; ") : "none"}`,
	];
}
