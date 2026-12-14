// `show v:<variant> --blind [--with v:<other>]` (ideas-and-judge#1265): the replies of one or two versions mixed under
// neutral ids, beside what good means, and nothing that names a version. A grade given on an id lands on its try.
import { createHash } from "node:crypto";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { replyValueAt, structuredOf } from "../lib/reply-paths";
import { answerOf, refused } from "../lib/verb-answers";
import type { TryRecord } from "../records";
import type { LabContext } from "./lab-context";
import { answerText } from "./lab-sending";

const NEUTRAL_ID = /^r-[0-9a-f]{8}$/;

/** A try's neutral id: the same at every read, saying nothing of its variant or number. */
const neutralIdOf = (variant: string, n: number): string =>
	`r-${createHash("sha256").update(`${variant}|${n}`).digest("hex").slice(0, 8)}`;

/** The try a neutral id stands for; undefined when the text is no such id, `missing` when no try has it. */
export function tryOfNeutralId(
	context: LabContext,
	typed: string,
): { variant: string; n: number } | "missing" | undefined {
	if (!NEUTRAL_ID.test(typed)) return undefined;
	for (const lab of context.records.labs.list())
		for (const { name } of context.records.variants.ofLab(lab.name))
			for (const { n, kind } of context.records.tries.ofVariant(name))
				if (kind === "try" && neutralIdOf(name, n) === typed)
					return { variant: name, n };
	return "missing";
}

type ReplyBlock = { type?: string; name?: unknown; input?: unknown };

/**
 * The answer alone, its text pretty when it is JSON, then each tool call's name and input, in the reply's order: never
 * the response, which carries the model and the usage, nor a call's id or the thinking.
 */
export function replyTextOf(held: TryRecord): string {
	const content = (held.response as { content?: ReplyBlock[] } | null)?.content;
	if (
		Array.isArray(content) &&
		content.some((block) => block.type === "tool_use")
	)
		return content
			.map((block) =>
				block.type === "tool_use"
					? answerText({
							content: [
								{ type: block.type, name: block.name, input: block.input },
							],
						})
					: replyTextOf({ ...held, response: { content: [block] } }),
			)
			.filter(Boolean)
			.join("\n");
	const text = structuredOf(
		replyValueAt(
			{ response: held.response, usage: held.usage },
			"response.text",
		),
	);
	if (typeof text === "string") return text;
	return text == null
		? answerText(held.response)
		: JSON.stringify(text, null, 2);
}

export function blindShown(
	context: LabContext,
	typed: string,
	typedOther: string | undefined,
): VerbAnswer {
	const names = [typed, ...(typedOther ? [typedOther] : [])].map((each) =>
		each.replace(/^v:/, ""),
	);
	const usage = [gbenchLine("show", "--help")];
	const unknown = names.find((name) => !context.records.variants.get(name));
	if (unknown !== undefined || new Set(names).size < names.length)
		return refused(
			context,
			"show",
			unknown === undefined
				? "--blind --with takes another variant than its own"
				: `no variant v:${unknown}: --blind reads v:<variant> [--with v:<other>]`,
			usage,
		);
	const experiment = Experiment.judging(context, names[0] ?? "");
	if (!experiment)
		return refused(
			context,
			"show",
			`v:${names[0]} is in no experiment: a blind read needs what good means`,
			[gbenchLine("experiment", "--help")],
		);
	const sides = names.map((name) =>
		context.records.tries
			.ofVariant(name)
			.filter((each) => each.kind === "try" && each.status === "answered")
			.map((each) => ({
				id: neutralIdOf(name, each.n),
				text: replyTextOf(each),
			}))
			.sort((a, b) => (a.id < b.id ? -1 : 1)),
	);
	const empty = sides.findIndex((side) => side.length === 0);
	if (empty >= 0)
		return refused(
			context,
			"show",
			`v:${names[empty]} has no answered try to judge`,
			[gbenchLine("show", `v:${names[empty]}`)],
		);
	// as many of each, so the numbers never tell the versions apart: the lowest ids stay
	const each = Math.min(...sides.map((side) => side.length));
	const left = sides.reduce((sum, side) => sum + side.length - each, 0);
	const replies = sides
		.flatMap((side) => side.slice(0, each))
		.sort((a, b) => (a.id < b.id ? -1 : 1));
	const { good, checks } = experiment.mandate;
	const judged = checks?.filter((check) => check.by === "judge");
	const address = `gbench://${context.records.project.name}/exp:${experiment.id}`;
	return {
		...answerOf(
			context,
			"lab",
			[
				...(judged?.length
					? judged.map((check) => `${check.name}: ${check.passesWhen}`)
					: [`good: ${good}`]),
				`${replies.length} replies${sides.length > 1 ? ", mixed" : ""}${left ? `; ${left} more left out, those with the highest ids` : ""}`,
				...replies.flatMap((reply) => [
					reply.id,
					reply.text.replace(/^/gm, "    "),
				]),
			].join("\n"),
			// the file is the judge's: nothing in it is for the agent
			[],
			EXIT.done,
			{ ...(judged?.length ? { checks: judged } : { good }), left, replies },
		),
		address,
	};
}
