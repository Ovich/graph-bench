// The wizard's rubric step (node-replay §3): a rubric file read and checked, every fault at once, each naming its field;
// a programmatic criterion's check checked here too, not first at compare (SH-1, SH-2). Ported from the
// tag's experiment-mandate.ts rubric form, on node samples: a criterion names the nodes it reads, a guardrail the nodes
// it holds on.
import {
	ANCHORED_GRADES,
	type CriterionGrader,
	type CriterionThreshold,
	type NodesNamed,
	type Rubric,
	type RubricCriterion,
} from "@graph-bench/contracts";
import { LLM_CRITERIA_MOST } from "./consts";

export const RUBRIC_FORM = `{ "criteria": [{ name, asks, grader?, nodes?, scale?, brief?, check?, threshold?, guardrail? }], "judge"?: "<brief file>", "why"?: "<why>" }; grader: "pairwise" (default), "single" or "programmatic" (a check, pass or fail: "check": "words 45-65" or a file of checks/); nodes: ["<node>", …] or "*" (default); scale: ${ANCHORED_GRADES} anchors, grade 1 first, as a list or { "1": …, "5": … }; brief: a single grader's; threshold: { "min": 4, "share": 0.9 } (programmatic: { "share": 0.9 }); guardrail: true (on the nodes it reads) or ["<node>", …]; at most ${LLM_CRITERIA_MOST} graded by an LLM`;

const NAME = /^[\w-]+( [\w-]+)*$/;
const GRADERS: readonly CriterionGrader[] = [
	"pairwise",
	"single",
	"programmatic",
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string =>
	typeof value === "string" && value.trim() !== "";

/** What the file holds, or every fault in it, one a line (SH-2). */
export type RubricRead = { rubric: Rubric } | { refused: string };

/** What the rubric step reads beside the file: the judge's brief (relative to the project's folder), a check's faults. */
export interface RubricReading {
	readFile: (path: string) => string;
	/** What is wrong with a programmatic criterion's check (a built-in's argument; a file there, loading, declaring nodes). */
	checkFault: (check: string) => string | undefined;
	/** The cases' graph and its nodes, when known: every node a criterion or guardrail names is one of them (NEW-2). */
	graphNodes?: { graph: string; nodes: string[]; from: string };
}

export function readRubric(
	text: string,
	at: string,
	reading: RubricReading,
): RubricRead {
	let given: unknown;
	try {
		given = JSON.parse(text);
	} catch {
		return { refused: `not JSON: ${RUBRIC_FORM}` };
	}
	if (
		!isRecord(given) ||
		!Array.isArray(given.criteria) ||
		!given.criteria.length
	)
		return { refused: `no criteria: ${RUBRIC_FORM}` };
	const faults: string[] = [];
	const criteria: RubricCriterion[] = [];
	for (const each of given.criteria) {
		const read = criterionOf(each, reading);
		if (Array.isArray(read)) {
			faults.push(...read);
			continue;
		}
		if (criteria.some((held) => held.name === read.name))
			faults.push(`criterion ${read.name}: a name once`);
		else criteria.push(read);
	}
	const byLlm = criteria.filter((each) => each.grader !== "programmatic");
	if (byLlm.length > LLM_CRITERIA_MOST)
		faults.push(
			`${byLlm.length} criteria graded by an LLM: at most ${LLM_CRITERIA_MOST}; make the others programmatic checks`,
		);
	let judge: Rubric["judge"];
	if (given.judge !== undefined && !isText(given.judge))
		faults.push('judge: the brief file\'s path, "judges/coach.md"');
	else if (isText(given.judge)) {
		try {
			judge = { name: given.judge, text: reading.readFile(given.judge) };
		} catch {
			faults.push(`judge: no file ${given.judge}`);
		}
	}
	if (given.why !== undefined && !isText(given.why))
		faults.push("why: one line");
	if (faults.length)
		return {
			refused: `${faults.length === 1 ? "1 fault" : `${faults.length} faults`}\n${faults.map((fault) => `  ${fault}`).join("\n")}`,
		};
	return {
		rubric: {
			criteria,
			...(judge ? { judge } : {}),
			at,
			...(isText(given.why) ? { why: given.why } : {}),
		},
	};
}

/** One criterion, or every fault in it. */
function criterionOf(
	given: unknown,
	{ checkFault, graphNodes }: RubricReading,
): RubricCriterion | string[] {
	if (!isRecord(given)) return [`each criterion an object: ${RUBRIC_FORM}`];
	const name = typeof given.name === "string" ? given.name : "";
	const faults: string[] = [];
	const shownName = NAME.test(name) ? name : JSON.stringify(given.name ?? null);
	const fault = (why: string) => faults.push(`criterion ${shownName}: ${why}`);
	if (!NAME.test(name)) fault("name: words of letters, digits or -");
	if (!isText(given.asks)) fault("asks: the question, one line");
	const grader = given.grader ?? "pairwise";
	if (!GRADERS.includes(grader as CriterionGrader))
		fault(`grader: ${GRADERS.map((each) => `"${each}"`).join(", ")}`);
	const nodes = nodesOf(given.nodes ?? "*");
	if (!nodes) fault('nodes: ["<node>", …] or "*"');
	const unknownIn = (named: NodesNamed | undefined): string[] =>
		graphNodes && Array.isArray(named)
			? named.filter((node) => !graphNodes.nodes.includes(node))
			: [];
	const unknownNodes = unknownIn(nodes);
	if (graphNodes && unknownNodes.length)
		fault(
			`nodes: ${unknownNodes.join(", ")} not in ${graphNodes.graph} (${graphNodes.from}); its nodes: ${graphNodes.nodes.join(", ")}`,
		);
	const isProgram = grader === "programmatic";
	if (isProgram && !isText(given.check))
		fault(
			'check: a programmatic criterion\'s, "words 45-65" or a file of checks/',
		);
	if (isProgram && isText(given.check)) {
		const wrong = checkFault(given.check.trim());
		if (wrong) fault(wrong);
	}
	if (!isProgram && given.check !== undefined)
		fault('check is a programmatic criterion\'s: "grader": "programmatic"');
	if (isProgram && (given.scale !== undefined || given.brief !== undefined))
		fault("scale and brief are an LLM grader's: a check passes or fails");
	const scale = given.scale === undefined ? undefined : scaleOf(given.scale);
	if (given.scale !== undefined && !scale)
		fault(`scale: ${ANCHORED_GRADES} anchors, grade 1 first, one line each`);
	if (
		given.brief !== undefined &&
		(!isText(given.brief) || grader !== "single")
	)
		fault('brief: text, told to a single grader ("grader": "single")');
	const threshold =
		given.threshold === undefined
			? undefined
			: thresholdOf(given.threshold, isProgram);
	if (given.threshold !== undefined && !threshold)
		fault(
			isProgram
				? 'threshold: { "share": 0.9 }, a pass rate 0 to 1'
				: `threshold: { "min": 4, "share": 0.9 }, a grade 1-${ANCHORED_GRADES} and a share 0 to 1`,
		);
	const guardrail =
		given.guardrail === undefined || given.guardrail === false
			? undefined
			: given.guardrail === true
				? nodes
				: nodesOf(given.guardrail);
	if (given.guardrail !== undefined && given.guardrail !== false && !guardrail)
		fault('guardrail: true, or the nodes it holds on, ["<node>", …]');
	if (
		Array.isArray(guardrail) &&
		Array.isArray(nodes) &&
		guardrail.some((node) => !nodes.includes(node))
	)
		fault("guardrail: only nodes the criterion reads");
	if (faults.length || !nodes || !isText(given.asks)) return faults;
	return {
		name,
		asks: given.asks.trim(),
		grader: grader as CriterionGrader,
		nodes,
		...(scale ? { scale } : {}),
		...(isText(given.brief) ? { brief: given.brief } : {}),
		...(isText(given.check) ? { check: given.check.trim() } : {}),
		...(threshold ? { threshold } : {}),
		...(guardrail ? { guardrail } : {}),
	};
}

function nodesOf(value: unknown): NodesNamed | undefined {
	if (value === "*") return "*";
	return Array.isArray(value) && value.length && value.every(isText)
		? (value as string[])
		: undefined;
}

/** Anchors, grade 1 first: a list, or `{ "1": …, "5": … }`. */
function scaleOf(value: unknown): string[] | undefined {
	const lines = Array.isArray(value)
		? value
		: isRecord(value)
			? Array.from(
					{ length: ANCHORED_GRADES },
					(_, at) => value[String(at + 1)],
				)
			: [];
	return lines.length === ANCHORED_GRADES &&
		lines.every((line) => isText(line) && !line.includes("\n"))
		? (lines as string[]).map((line) => line.trim())
		: undefined;
}

function thresholdOf(
	value: unknown,
	isProgram: boolean,
): CriterionThreshold | undefined {
	if (!isRecord(value)) return undefined;
	const { min, share } = value;
	if (typeof share !== "number" || share < 0 || share > 1) return undefined;
	if (isProgram) return min === undefined ? { share } : undefined;
	if (typeof min !== "number" || min < 1 || min > ANCHORED_GRADES)
		return undefined;
	return { min, share };
}
