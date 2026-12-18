// The wizard's rubric step (node-replay §3): a rubric file read and checked, each fault naming its field. Ported from the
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

/** What the file holds, or what is wrong with it. */
export type RubricRead = { rubric: Rubric } | { refused: string };

/** `readFile` reads the judge's brief, a path relative to the project's folder. */
export function readRubric(
	text: string,
	at: string,
	readFile: (path: string) => string,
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
	const criteria: RubricCriterion[] = [];
	for (const each of given.criteria) {
		const read = criterionOf(each);
		if (typeof read === "string") return { refused: read };
		if (criteria.some((held) => held.name === read.name))
			return { refused: `criterion ${read.name}: a name once` };
		criteria.push(read);
	}
	const byLlm = criteria.filter((each) => each.grader !== "programmatic");
	if (byLlm.length > LLM_CRITERIA_MOST)
		return {
			refused: `${byLlm.length} criteria graded by an LLM: at most ${LLM_CRITERIA_MOST}; make the others programmatic checks`,
		};
	if (given.judge !== undefined && !isText(given.judge))
		return { refused: 'judge: the brief file\'s path, "judges/coach.md"' };
	let judge: Rubric["judge"];
	if (isText(given.judge)) {
		try {
			judge = { name: given.judge, text: readFile(given.judge) };
		} catch {
			return { refused: `judge: no file ${given.judge}` };
		}
	}
	if (given.why !== undefined && !isText(given.why))
		return { refused: "why: one line" };
	return {
		rubric: {
			criteria,
			...(judge ? { judge } : {}),
			at,
			...(isText(given.why) ? { why: given.why } : {}),
		},
	};
}

/** One criterion, or what is wrong with it. */
function criterionOf(given: unknown): RubricCriterion | string {
	if (!isRecord(given)) return `each criterion an object: ${RUBRIC_FORM}`;
	const name = typeof given.name === "string" ? given.name : "";
	if (!NAME.test(name))
		return `criterion ${JSON.stringify(given.name ?? null)}: name: words of letters, digits or -`;
	const fault = (why: string) => `criterion ${name}: ${why}`;
	if (!isText(given.asks)) return fault("asks: the question, one line");
	const grader = given.grader ?? "pairwise";
	if (!GRADERS.includes(grader as CriterionGrader))
		return fault(`grader: ${GRADERS.map((each) => `"${each}"`).join(", ")}`);
	const nodes = nodesOf(given.nodes ?? "*");
	if (!nodes) return fault('nodes: ["<node>", …] or "*"');
	const isProgram = grader === "programmatic";
	if (isProgram && !isText(given.check))
		return fault(
			'check: a programmatic criterion\'s, "words 45-65" or a file of checks/',
		);
	if (!isProgram && given.check !== undefined)
		return fault(
			'check is a programmatic criterion\'s: "grader": "programmatic"',
		);
	if (isProgram && (given.scale !== undefined || given.brief !== undefined))
		return fault(
			"scale and brief are an LLM grader's: a check passes or fails",
		);
	const scale = given.scale === undefined ? undefined : scaleOf(given.scale);
	if (given.scale !== undefined && !scale)
		return fault(
			`scale: ${ANCHORED_GRADES} anchors, grade 1 first, one line each`,
		);
	if (
		given.brief !== undefined &&
		(!isText(given.brief) || grader !== "single")
	)
		return fault('brief: text, told to a single grader ("grader": "single")');
	const threshold =
		given.threshold === undefined
			? undefined
			: thresholdOf(given.threshold, isProgram);
	if (given.threshold !== undefined && !threshold)
		return fault(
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
		return fault('guardrail: true, or the nodes it holds on, ["<node>", …]');
	if (
		Array.isArray(guardrail) &&
		Array.isArray(nodes) &&
		guardrail.some((node) => !nodes.includes(node))
	)
		return fault("guardrail: only nodes the criterion reads");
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
