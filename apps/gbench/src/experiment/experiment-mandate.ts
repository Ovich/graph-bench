// A draft's setup file (D2, D10): JSON from a file or stdin, each part it holds checked, `involve` read into its closed
// union (D15); a rubric file alone. What a mandate says is rendered here too, as the human reads it.
import type {
	InvolveMode,
	InvolveTrigger,
	Mandate,
	MandateCheck,
	MandateRubric,
	SetupPart,
} from "@graph-bench/contracts";
import { ANCHORED_MOST, involveWordsOf } from "@graph-bench/contracts";
import { scriptError } from "../lib/check-scripts";
import { moneyText } from "../lib/money-text";
import { namedByText } from "../lib/named-by-text";
import { plural } from "../lib/plural";
import { INVOLVE_DEFAULT } from "./consts";

/** A mandate refused: the field at fault and why. */
export interface MandateRefusal {
	refused: string;
	/** The line that gets past it, when it is not the help. */
	next?: string;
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
		if (peer.name === "human")
			return refusal("peers: human is the person you work for, not a peer");
		peers.push({ name: peer.name, looksFor: peer.looks_for });
	}
	return peers;
}

const CHECKS_FORM =
	'rubric: { "judged": [{ name, asks, grader?, guardrail?, scale?, brief?, threshold?, examples? }], at most 5, "checks": [{ name, passes_when, script, guardrail?, threshold? }], any number, 2 or more in all, each name its own, "judge": "<brief file>" }; grader: "pairwise" (default: an LLM reads both answers and picks) or "single" (an LLM grades each answer alone, told brief); a check is a programmatic grader, deterministic: script "words 45-65", "numbers-in-sources" or a file of the project\'s checks folder; guardrail: true, the version must not be clearly worse on it; scale: { "1": "<what a 1 is>", … "5": "…" }, graded 1 to 5 by them; threshold: { "min": 4, "share": 0.9 } (a check: { "share": 0.9 }), a bar read beside the evidence, never blocking; examples: [{ "text", "grade", "why" }], replies its judges are shown as examples of a level, never a golden sample';
/** Judged criteria a rubric holds at most; a script's checks, any number. */
export const JUDGED_MOST = 5;

/** What is wrong with one criterion or check of a rubric, naming the field; or nothing. */
function checkError(check: unknown): string | undefined {
	if (!isRecord(check)) return `each criterion an object: ${CHECKS_FORM}`;
	const kind = check[CHECK] ? "check" : "judged";
	const name = typeof check.name === "string" ? check.name : "";
	if (!/^[\w-]+( [\w-]+)*$/.test(name))
		return `${kind} ${JSON.stringify(check.name ?? null)}: name: words, letters, digits or -`;
	const said = check.asks ?? check.passes_when;
	if (typeof said !== "string" || !said.trim())
		return `${kind} ${name}: ${kind === "check" ? "passes_when" : "asks"}: the question, one line`;
	if (check.by !== undefined)
		return `${kind} ${name}: by is now grader: "grader": "pairwise" or "single"; a check is graded by its script`;
	if (
		check.grader !== undefined &&
		(kind === "check" || (check.grader !== PAIRWISE && check.grader !== SINGLE))
	)
		return kind === "check"
			? `check ${name}: grader: a check is a programmatic grader, its script names it`
			: `judged ${name}: grader: "${PAIRWISE}" or "${SINGLE}"`;
	if (check.threshold !== undefined && !thresholdOf(check.threshold, kind))
		return `${kind} ${name}: threshold: ${kind === "check" ? '{ "share": 0.9 }, a pass rate 0 to 1' : '{ "min": 4, "share": 0.9 }, a grade and a share 0 to 1'}`;
	if (
		kind === "check" &&
		(check.scale !== undefined || check.brief !== undefined)
	)
		return `check ${name}: scale and brief are a judged criterion's: a check passes or fails`;
	if (check.scale !== undefined && !scaleOf(check.scale))
		return `judged ${name}: scale: { "1": "<what a 1 is>", "2": …, "5": "…" }, ${ANCHORED_MOST} lines, each one line`;
	if (
		check.brief !== undefined &&
		(typeof check.brief !== "string" || !check.brief.trim())
	)
		return `judged ${name}: brief: what its dedicated judge is told, text`;
	if (check.brief !== undefined && check.grader !== SINGLE)
		return `judged ${name}: brief is told to a single grader: add "grader": "${SINGLE}"`;
	if (check.examples !== undefined) {
		if (kind === "check")
			return `check ${name}: examples are a judged criterion's: a check passes or fails`;
		if (!examplesOf(check.examples, check.scale))
			return `judged ${name}: examples: [{ "text": "<a reply>", "grade": 1-${check.scale !== undefined ? ANCHORED_MOST : 10}, "why": "<one line>" }], at most ${EXAMPLES_MOST}`;
	}
	if ("gate" in check)
		return `${kind} ${name}: gate is now guardrail: "guardrail": true`;
	if (check.guardrail !== undefined && typeof check.guardrail !== "boolean")
		return `${kind} ${name}: guardrail: true or false`;
	if (check.script !== undefined) {
		if (kind !== "check")
			return `judged ${name}: a script is a check's, not a judged criterion's: move it to "checks"`;
		if (typeof check.script !== "string" || !check.script.trim())
			return `check ${name}: script: "words 45-65", "numbers-in-sources" or a file's name`;
		const wrong = scriptError(undefined, check.script);
		if (wrong) return `check ${name}: ${wrong}`;
	}
	return undefined;
}

/** A judged criterion graded by a judge of its own, as the rubric file says it. */
/** The rubric file's graders of a judged criterion; a check's is its script. */
const PAIRWISE = "pairwise";
const SINGLE = "single";
/** Marks a check while one list holds both; never read from the file. */
const CHECK = "\u0000check";

/** A bar: `{ min, share }` for a grade, `{ share }` for a check's pass rate; else none. */
function thresholdOf(
	value: unknown,
	kind: "check" | "judged",
): { min?: number; share: number } | undefined {
	if (!isRecord(value)) return undefined;
	const { min, share } = value;
	if (typeof share !== "number" || share < 0 || share > 1) return undefined;
	if (kind === "check") return min === undefined ? { share } : undefined;
	if (typeof min !== "number" || min < 1 || min > 10) return undefined;
	return { min, share };
}

/** Examples a judged criterion shows its judges at most. */
export const EXAMPLES_MOST = 6;

/** `[{ text, grade, why }]`, each grade within the criterion's scale; else none. */
function examplesOf(
	value: unknown,
	scale: unknown,
): { text: string; grade: number; why: string }[] | undefined {
	if (!Array.isArray(value) || !value.length || value.length > EXAMPLES_MOST)
		return undefined;
	const top = scale !== undefined ? ANCHORED_MOST : 10;
	const read = value.map((each) =>
		isRecord(each) &&
		typeof each.text === "string" &&
		each.text.trim() &&
		Number.isInteger(each.grade) &&
		(each.grade as number) >= 1 &&
		(each.grade as number) <= top &&
		typeof each.why === "string" &&
		each.why.trim()
			? {
					text: each.text.trim(),
					grade: each.grade as number,
					why: each.why.trim(),
				}
			: undefined,
	);
	return read.every(Boolean)
		? (read as { text: string; grade: number; why: string }[])
		: undefined;
}

/** Anchors, grade 1 first: `{ "1": …, "5": … }` or a list of five; else none. */
function scaleOf(value: unknown): string[] | undefined {
	const lines = Array.isArray(value)
		? value
		: isRecord(value)
			? Array.from({ length: ANCHORED_MOST }, (_, at) => value[String(at + 1)])
			: [];
	const exact =
		lines.length === ANCHORED_MOST &&
		(Array.isArray(value) ||
			Object.keys(value as object).length === ANCHORED_MOST);
	return exact &&
		lines.every(
			(line) => typeof line === "string" && line.trim() && !line.includes("\n"),
		)
		? lines.map((line) => String(line).trim())
		: undefined;
}

/** `good` as a rubric (ideas-and-judge#1265). */
function checksOf(value: unknown[]): MandateCheck[] | MandateRefusal {
	const wrong = value.map(checkError).find(Boolean);
	if (wrong) return refusal(`${wrong}; ${CHECKS_FORM}`);
	const checks = (value as Record<string, unknown>[]).map(
		(check): MandateCheck => ({
			name: String(check.name),
			passesWhen: String(check.asks ?? check.passes_when).trim(),
			grader: check[CHECK]
				? "script"
				: check.grader === SINGLE
					? SINGLE
					: PAIRWISE,
			...(check.guardrail ? { guardrail: true as const } : {}),
			...(check.threshold !== undefined
				? {
						threshold: thresholdOf(
							check.threshold,
							check[CHECK] ? "check" : "judged",
						) as { min?: number; share: number },
					}
				: {}),
			...(check.scale !== undefined
				? { scale: scaleOf(check.scale) as string[] }
				: {}),
			...(typeof check.brief === "string" ? { brief: check.brief.trim() } : {}),
			...(check.examples !== undefined
				? {
						examples: examplesOf(check.examples, check.scale) as {
							text: string;
							grade: number;
							why: string;
						}[],
					}
				: {}),
			...(typeof check.script === "string"
				? { script: check.script.trim() }
				: {}),
		}),
	);
	const names = new Set(checks.map((check) => check.name));
	if (names.size !== checks.length)
		return refusal(`each name its own; ${CHECKS_FORM}`);
	if (checks.filter((check) => check.grader !== "script").length > JUDGED_MOST)
		return refusal(`at most ${JUDGED_MOST} judged criteria; ${CHECKS_FORM}`);
	if (checks.length < 2)
		return refusal(`2 or more criteria and checks in all; ${CHECKS_FORM}`);
	return checks;
}

/** The project's own instructions to the judge, kept whole: what was agreed is what every judge is told. */
function judgeOf(
	path: unknown,
	readFile: (path: string) => string,
): MandateRubric["judge"] | MandateRefusal {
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

type Good = Pick<MandateRubric, "good" | "checks" | "judge">;

/** What good means, of a setup file's rubric or of a rubric file: `judged` and `checks`, or `good` as before. */
function goodOf(
	{
		good: typedGood,
		judged,
		checks: scripts,
		judge: path,
	}: Record<string, unknown>,
	readFile: (path: string) => string,
): Good | MandateRefusal {
	const good =
		Array.isArray(judged) || Array.isArray(scripts)
			? [
					...(Array.isArray(judged) ? judged : []),
					...(Array.isArray(scripts) ? scripts : []).map((each) =>
						isRecord(each) ? { ...each, [CHECK]: true } : each,
					),
				]
			: Array.isArray(typedGood)
				? // the one-list form marks a check by `"grader": "script"`
					typedGood.map((each) => {
						if (!isRecord(each) || each.grader !== "script") return each;
						const { grader: _, ...rest } = each;
						return { ...rest, [CHECK]: true };
					})
				: typedGood;
	const checks = Array.isArray(good) ? checksOf(good) : undefined;
	if (checks && "refused" in checks) return checks;
	const said = checks
		? checks.map((check) => `${check.name}: ${check.passesWhen}`).join("; ")
		: good;
	if (typeof said !== "string" || !said.trim()) return refusal(CHECKS_FORM);
	const judge = judgeOf(path, readFile);
	if (judge && "refused" in judge) return judge;
	return {
		good: said.trim(),
		...(checks ? { checks } : {}),
		...(judge ? { judge } : {}),
	};
}

/** `--rubric <file>`: `{ judged, checks, judge? }`, `{ good: [ … ], judge? }` as before, or the list alone. */
export function rubricOf(
	text: string,
	readFile: (path: string) => string,
): Good | MandateRefusal {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return refusal("the file is not JSON");
	}
	const file = Array.isArray(parsed) ? { good: parsed } : parsed;
	return isRecord(file) ? goodOf(file, readFile) : refusal(CHECKS_FORM);
}

/** The parts a setup file gives, each checked; the rest left as they are. */
export interface SetupGiven {
	cases?: NonNullable<Mandate["cases"]>;
	/** The cases as typed, counted against the labs once read. */
	casesTyped?: CasesTyped;
	rubric?: Good;
	budget?: number;
	involve?: InvolveMode;
	read?: string[];
	peers?: Mandate["peers"];
	selfCheck?: false;
	confirm?: Mandate["confirm"];
	/** The reader and sources folder every compare reads, as typed: checked once the project's folders are known. */
	given?: { replies?: string; sources?: string };
	/** Each part's why, the file's `why` for those it names none for. */
	whys: Partial<Record<SetupPart, string>>;
	/** The parts typed as flags: each says why. */
	typed?: SetupPart[];
}

export const SETUP_PARTS: readonly SetupPart[] = [
	"cases",
	"rubric",
	"budget",
	"involve",
];

/** `--cases <tag:<tag>|lab> [--test <tag:<tag>|lab>]`: the tuning and the test cases named, counted later against the labs. */
export interface CasesTyped {
	of: string;
	testOf?: string;
	source?: string;
}

export const CASES_FORM =
	"cases: name them: --cases tag:<tag> [--test tag:<tag>] (or one lab); send or import their labs first (outside the experiment)";

/** The names typed for the cases, before their labs are counted: a tag, or one lab; never a count. */
export function casesTyped(
	cases: unknown,
	test?: unknown,
	source?: unknown,
): CasesTyped | MandateRefusal {
	const nameOf = (typed: unknown) => {
		const name = typeof typed === "string" ? typed.trim() : "";
		return name && !/^\d+$/.test(name) && !/\s/.test(name) ? name : undefined;
	};
	const of = nameOf(cases);
	if (!of) return refusal(CASES_FORM);
	const typedTest = test === undefined || test === "" ? undefined : test;
	const testOf = typedTest === undefined ? undefined : nameOf(typedTest);
	if (typedTest !== undefined && !testOf) return refusal(CASES_FORM);
	if (testOf === of)
		return refusal("cases: the test set differs from the tuning set");
	return {
		of,
		...(testOf ? { testOf } : {}),
		...(typeof source === "string" && source.trim()
			? { source: source.trim() }
			: {}),
	};
}

export const INVOLVE_FORM =
	"involve: one of together, at-end, every <n> rounds, every $<x>, on [keep, out-of-mandate, against-good, budget <share>]";

/** A setup file (or a mandate file of before: `good` and `judge` are its rubric): refused naming the part at fault. */
export function setupFileOf(
	question: string | undefined,
	text: string,
	readFile: (path: string) => string,
): SetupGiven | MandateRefusal {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return refusal("the setup is not JSON");
	}
	if (!isRecord(parsed)) return refusal("the setup is not a JSON object");
	if (
		question !== undefined &&
		parsed.question !== undefined &&
		String(parsed.question).trim() !== question
	)
		return refusal("question: the file's differs from the command line's");
	const whys = isRecord(parsed.whys) ? parsed.whys : {};
	const fileWhy = typeof parsed.why === "string" ? parsed.why.trim() : "";
	const given: SetupGiven = { whys: {} };
	const said = (part: SetupPart) => {
		const why = whys[part];
		given.whys[part] =
			typeof why === "string" && why.trim() ? why.trim() : fileWhy;
	};
	if (parsed.baseline !== undefined)
		return refusal(
			"baseline: not a part: it is the cases' current requests, drawn after the yes",
		);
	if (parsed.cases !== undefined) {
		const cases = isRecord(parsed.cases)
			? casesTyped(
					parsed.cases.of ?? parsed.cases.tag,
					parsed.cases.test,
					parsed.cases.source,
				)
			: casesTyped(parsed.cases);
		if ("refused" in cases) return cases;
		given.casesTyped = cases;
		said("cases");
	}
	const rubric = isRecord(parsed.rubric)
		? parsed.rubric
		: Array.isArray(parsed.rubric)
			? { good: parsed.rubric }
			: parsed.good !== undefined
				? { good: parsed.good, judge: parsed.judge }
				: undefined;
	if (rubric) {
		const good = goodOf(rubric, readFile);
		if ("refused" in good) return good;
		given.rubric = good;
		said("rubric");
	}
	if (parsed.budget !== undefined) {
		if (typeof parsed.budget !== "number" || !(parsed.budget > 0))
			return refusal("budget: dollars above 0");
		given.budget = parsed.budget;
		said("budget");
	}
	if (parsed.involve !== undefined) {
		const involve =
			typeof parsed.involve === "string"
				? involveOf(parsed.involve)
				: undefined;
		if (!involve) return refusal(INVOLVE_FORM);
		given.involve = involve;
		said("involve");
	}
	if (parsed.read !== undefined) {
		const read = parsed.read;
		if (
			!Array.isArray(read) ||
			read.length === 0 ||
			read.some((path) => typeof path !== "string" || !path.trim())
		)
			return refusal("read: the reply paths to read, a list");
		given.read = read as string[];
	}
	if (parsed.peers !== undefined) {
		const peers = peersOf(parsed.peers);
		if ("refused" in peers) return peers;
		given.peers = peers;
	}
	if (parsed.self_check === false) given.selfCheck = false;
	if (parsed.confirm !== undefined) {
		const { mode = "ask", samples = 5 } = isRecord(parsed.confirm)
			? parsed.confirm
			: {};
		if (
			!["ask", "auto", "off"].includes(String(mode)) ||
			!Number.isInteger(samples) ||
			(samples as number) < 1 ||
			(samples as number) > 20
		)
			return refusal(
				'confirm: { "mode": "ask" | "auto" | "off", "samples": 1 to 20 }: kept versions confirmed, asked after each keep, run by you, or not',
			);
		given.confirm = {
			mode: mode as "ask" | "auto" | "off",
			samples: samples as number,
		};
	}
	for (const key of ["replies", "sources"] as const) {
		const value = parsed[key];
		if (value === undefined) continue;
		if (typeof value !== "string" || !value.trim())
			return refusal(
				key === "replies"
					? "replies: a reader's name, the file <name>.mjs in the readers folder"
					: "sources: a folder of <case>.txt",
			);
		given.given = { ...given.given, [key]: value.trim() };
	}
	return given;
}

/** A draft's mandate before any part is set. */
export const emptyMandate = (question: string): Mandate => ({
	question,
	read: ["response.content[0].text"],
	budget: 0,
	involve: involveOf(INVOLVE_DEFAULT) as InvolveMode,
	peers: [],
	parts: {},
});

export const JUDGE_WHOLE = "; whole: gbench show '@exp' --all";

/** The judge's instructions, how long, and what of them is new: the human agrees to them as to the criteria. */
export function judgeWords(
	{ judge }: Pick<MandateRubric, "judge">,
	before?: Pick<MandateRubric, "judge">,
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

/** The mandate and its rubric as the human reads them. */
export function mandateLines(
	mandate: Mandate,
	rubric: Good | undefined,
): string[] {
	return [
		`question: ${mandate.question}`,
		...(mandate.baseline ? [`baseline: ${mandate.baseline}`] : []),
		...(mandate.cases
			? [
					`cases agreed: ${mandate.cases.count}, ${mandate.cases.testCount} test${mandate.cases.source ? `, ${mandate.cases.source}` : ""}`,
				]
			: []),
		...(rubric?.checks
			? [
					"good:",
					...rubric.checks.map(
						(check) =>
							`  ${check.name}: ${check.passesWhen} (${[check.script ? `script ${check.script}` : check.grader === "script" ? "a check" : `the ${check.grader} grader`, ...(check.guardrail ? ["guardrail"] : [])].join(", ")})`,
					),
				]
			: rubric
				? [`good: ${rubric.good}`]
				: []),
		...(rubric?.judge ? [`judge: ${judgeWords(rubric)}${JUDGE_WHOLE}`] : []),
		`read: ${mandate.read.join(", ")}`,
		`budget: ${moneyText(mandate.budget)} for the question`,
		`involve: ${involveWordsOf(mandate.involve)}`,
		`peers: ${mandate.peers.length ? mandate.peers.map((peer) => `${peer.name} (${peer.looksFor})`).join("; ") : "none"}`,
	];
}
