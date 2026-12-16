// `gbench grade` (grades#1252): a grader attaches pass or fail to a run, a call or a try, with a one-line why and its
// name. The bench stores it and counts; it never grades. One grade from the flags, or many as JSON lines (`-`, '@file').
// Given on a neutral id (`show --blind`), it lands on the try and its answer never says which (ideas-and-judge#1265).
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { tryOfNeutralId } from "../lab/blind-answers";
import { callAddressOf, labAddressOf } from "../lab/lab-addresses";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { GradeTarget, Records } from "../records";
import { folderRunsOf } from "./folder-runs";
import { runOfAddress } from "./run-verbs";

type Context = Parameters<VerbHandler<Records>>[0];

interface Given {
	target: unknown;
	grade: unknown;
	why: unknown;
	by: unknown;
	source?: unknown;
	check?: unknown;
}

interface Graded {
	address: string;
	grade: "pass" | "fail";
	by: string;
	check?: string;
	/** A neutral id's experiment, for a `next:` that names no version. */
	blindIn?: string;
}

const GRADER = /^[A-Za-z0-9_.-]+( [A-Za-z0-9_.-]+)*$/;
const WHY_MAX = 300;
const NOT_GRADABLE =
	"grade a run (<graph_id>/<run>), a call (<graph_id>/<run>/<call>) or a try (v:<variant>/t:<n>)";

/** The address resolved to what it grades, or why not. */
function targetOf(
	context: Context,
	typed: string,
): { target: GradeTarget; address: string; blind?: true } | { why: string } {
	const neutral = tryOfNeutralId(context, typed);
	if (neutral === "missing") return { why: `no reply ${typed}` };
	if (neutral)
		return { target: { kind: "try", ...neutral }, address: typed, blind: true };
	const lab = labAddressOf(typed);
	if (lab) {
		if (lab.kind !== "try") return { why: NOT_GRADABLE };
		const held = context.records.tries
			.ofVariant(lab.variant)
			.find((each) => each.kind === "try" && each.n === lab.n);
		if (!held) return { why: `no try ${typed}` };
		// a try that failed to send has no answer to grade
		if (held.status === "failed")
			return {
				why: `${typed} failed (${held.error ?? "no answer"}): no answer to grade`,
			};
		return {
			target: { kind: "try", variant: lab.variant, n: lab.n },
			address: typed,
		};
	}
	const call = callAddressOf(typed);
	if (call?.block) return { why: NOT_GRADABLE };
	const runTyped = call ? `${call.graphId}/${call.run}` : typed;
	const run = runOfAddress(folderRunsOf(context), context, "grade", runTyped);
	if ("exit" in run) return { why: run.text };
	if (!call)
		return {
			target: { kind: "run", graphId: run.graphId, run: run.name },
			address: `${run.graphId}/${run.name}`,
		};
	const address = `${run.graphId}/${run.name}/${String(call.n).padStart(4, "0")}`;
	return context.records.calls.get(run, call.n)
		? {
				target: {
					kind: "call",
					graphId: run.graphId,
					run: run.name,
					n: call.n,
				},
				address,
			}
		: { why: `no model call ${address}` };
}

/** One grade checked and kept, or why not. */
function gradeOne(context: Context, given: Given): Graded | { why: string } {
	if (typeof given.target !== "string") return { why: "target: an address" };
	if (given.grade !== "pass" && given.grade !== "fail")
		return { why: "grade: pass or fail" };
	if (typeof given.why !== "string" || !given.why.trim())
		return { why: "why: one line" };
	if (/[\r\n]/.test(given.why)) return { why: "why: one line, no newline" };
	if (typeof given.by !== "string" || !GRADER.test(given.by))
		return {
			why: "by: the grader's name (letters, digits, _ . - and single spaces)",
		};
	if (given.source !== undefined && typeof given.source !== "string")
		return { why: "source: <file@commit>" };
	const resolved = targetOf(context, given.target);
	if ("why" in resolved) return resolved;
	const { target, blind } = resolved;
	const experiment =
		target.kind === "try"
			? Experiment.judging(context, target.variant)
			: undefined;
	const { check } = given;
	if (check !== undefined) {
		const names =
			experiment?.rubrics.at(-1)?.checks?.map((each) => each.name) ?? [];
		if (typeof check !== "string" || !names.includes(check))
			return {
				why: `check: ${names.length ? `one of ${names.join(", ")}` : "the experiment has no rubric"}, not ${String(check)}`,
			};
	}
	context.records.grades.add({
		target,
		...(check ? { check } : {}),
		...(blind ? { blind } : {}),
		ok: given.grade === "pass",
		why: given.why.trim().slice(0, WHY_MAX),
		by: given.by,
		...(given.source ? { source: given.source } : {}),
	});
	return {
		address: resolved.address,
		grade: given.grade,
		by: given.by,
		...(check ? { check } : {}),
		...(blind && experiment ? { blindIn: `exp:${experiment.id}` } : {}),
	};
}

const nextOf = (graded: Graded[]): string[] => {
	const first = graded[0]?.address;
	if (!first) return [];
	const blindIn = graded.find((each) => each.blindIn)?.blindIn;
	if (blindIn) return [gbenchLine("show", blindIn)];
	const shown = first.startsWith("v:")
		? first.replace(/\/t:\d+$/, "")
		: first.split("/").slice(0, 2).join("/");
	return [gbenchLine("show", shown)];
};

function batchAnswer(
	context: Context,
	text: string,
	defaults: Partial<Given>,
): VerbAnswer {
	const graded: Graded[] = [];
	const refusedLines: { line: number; why: string }[] = [];
	text.split("\n").forEach((raw, index) => {
		const line = raw.trim();
		if (!line) return;
		let given: Given;
		try {
			given = JSON.parse(line) as Given;
		} catch {
			refusedLines.push({ line: index + 1, why: "not a JSON line" });
			return;
		}
		const done = gradeOne(context, { ...defaults, ...given });
		if ("why" in done) refusedLines.push({ line: index + 1, why: done.why });
		else graded.push(done);
	});
	const pass = graded.filter((each) => each.grade === "pass").length;
	const graders = [...new Set(graded.map((each) => each.by))].join(", ");
	return answerOf(
		context,
		"grade",
		[
			`graded ${graded.length}: ${pass} pass, ${graded.length - pass} fail${graders ? ` (by ${graders})` : ""}; refused ${refusedLines.length}`,
			...refusedLines.map((each) => `line ${each.line}: ${each.why}`),
		].join("\n"),
		nextOf(graded),
		refusedLines.length ? EXIT.failed : EXIT.done,
		{ graded, refused: refusedLines },
	);
}

export const gradeVerb: VerbHandler<Records> = async (
	context,
	request: VerbRequest,
) => {
	const { by, source, check } = request.flags;
	const optional = {
		...(source === undefined ? {} : { source }),
		...(check === undefined ? {} : { check }),
	};
	// a judge's marks are filed as it returned them: who it is comes from the command
	if (request.inputText !== undefined)
		return batchAnswer(context, request.inputText, {
			...(by === undefined ? {} : { by }),
			...optional,
		});
	const [target, grade] = request.args;
	const done = gradeOne(context, {
		target,
		grade,
		why: request.flags.why,
		by,
		...optional,
	});
	if ("why" in done)
		return refused(context, "grade", done.why, [gbenchLine("grade", "--help")]);
	return answerOf(
		context,
		"grade",
		`graded ${done.address}: ${done.check ? `${done.check} ` : ""}${done.grade} (by ${done.by}) "${String(request.flags.why).trim()}"`,
		nextOf([done]),
		EXIT.done,
		{ graded: [done], refused: [] },
	);
};
