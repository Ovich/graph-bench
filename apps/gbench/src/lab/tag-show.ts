// `gbench show tag:<t>`: every try of each tagged lab's current variant in one read, as little as says it: the reply's
// text and its tool calls. Cut between labs, or whole in a file. A lab's earlier variants are read by `v:`.
import { resolve } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { answerOf, refused } from "../lib/verb-answers";
import type { TryRecord } from "../records";
import { TAG_SHOWN_TOKENS } from "./consts";
import { copyWriteFailureOf } from "./context-copy";
import { currentVariantOf, taggedLabs } from "./lab-batch";
import type { LabContext } from "./lab-context";

type Block = { type: string; text?: string; name?: string; input?: unknown };

/** The fields an agent reads of a try; what is absent is not written. */
const shownTryOf = ({
	round,
	n,
	status,
	cost,
	error,
	response,
}: TryRecord) => ({
	round,
	n,
	status,
	cost,
	error,
	content: ((response as { content?: Block[] })?.content ?? [])
		.filter(({ type }) => type === "text" || type === "tool_use")
		.map(({ type, text, name, input }): Block => ({ type, text, name, input })),
});

const tryText = (variant: string, each: ReturnType<typeof shownTryOf>) => [
	`v:${variant}/t:${each.n}  ${each.status === "answered" ? (each.cost === undefined ? "cost —" : moneyText(each.cost)) : `${each.status}  ${each.error ?? ""}`}`,
	...each.content.map(
		({ text, name, input }) =>
			text ?? `tool_use ${name} ${JSON.stringify(input)}`,
	),
];

export function tagShown(
	context: LabContext,
	tag: string,
	options: { maxTokens?: number; out?: string; version?: string },
): VerbAnswer {
	const tagged = taggedLabs(context, tag, "show");
	if (!Array.isArray(tagged)) return tagged;
	const experiment = context.records.experiments.current();
	const version =
		options.version === undefined
			? undefined
			: experiment &&
				Experiment.versionTyped(context, experiment, options.version);
	if (options.version !== undefined && !version)
		return refused(
			context,
			"show",
			`${options.version} is no version of an open experiment`,
			["gbench show '@exp'"],
		);
	const all = tagged.flatMap((lab) => {
		const variant = version
			? Experiment.request(version, lab.name)
			: currentVariantOf(lab);
		if (!variant) return [];
		const tries = context.records.tries.ofVariant(variant);
		return {
			variant,
			lab: lab.name,
			tries: tries.filter((each) => each.kind === "try").map(shownTryOf),
		};
	});
	const statuses = all.flatMap(({ tries }) => tries.map((each) => each.status));
	const counted = (status: string) =>
		statuses.filter((each) => each === status).length;
	const failed = counted("failed");
	const head = `tag ${tag}${version ? `, ${version.label}` : ""}: ${all.length} labs, ${counted("answered")} samples answered${failed ? `, ${failed} failed` : ""}`;
	const outLine = gbenchLine(
		"show",
		`tag:${tag}`,
		...(version ? ["--version", version.address] : []),
		"--out",
		`${tag}.json`,
	);
	// read whole, what comes next is the experiment's, else the tag's rates
	const after = experiment
		? "gbench show '@exp'"
		: gbenchLine("rates", "--tag", tag);
	const said = (lines: string[], next: string[], data: object) =>
		answerOf(context, "show", lines.join("\n"), next, EXIT.done, data);
	if (options.out) {
		const path = resolve(context.folder, options.out);
		const whole = JSON.stringify({ tag, labs: all });
		const failure = copyWriteFailureOf(path, whole);
		return failure
			? refused(context, "show", failure, [outLine])
			: said(
					[`${head}: ${Math.ceil(whole.length / 1000)} kB written to ${path}`],
					[after],
					{ tag, out: path },
				);
	}
	let room = (options.maxTokens ?? TAG_SHOWN_TOKENS) * 4;
	const over = all.findIndex((lab) => {
		room -= JSON.stringify(lab).length;
		return room < 0;
	});
	// a first lab larger than the bound is shown whole, alone
	const labs = over < 0 ? all : all.slice(0, Math.max(1, over));
	const truncated = labs.length < all.length;
	const lines = labs.flatMap(({ variant, tries }) =>
		tries.flatMap((each) => tryText(variant, each)),
	);
	const left = truncated ? [`${labs.length} of ${all.length} labs shown`] : [];
	return {
		...said([head, ...lines, ...left], [truncated ? outLine : after], {
			tag,
			labs,
		}),
		truncated,
	};
}
