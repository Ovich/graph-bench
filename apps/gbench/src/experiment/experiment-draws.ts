// A version's answers drawn again (the compare spec §3, "Fresh answers"): the line that does it and its price. A version
// kept because its answers won carries their luck into every later comparison, until it has others.
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import type { ExperimentRecord } from "../records";
import type { ExperimentContext } from "./experiment-rounds";
import { type HeldVersion, requestOf } from "./experiment-versions";

/** Answers a case, as a comparison takes by default. */
const TRIES = 3;

export function drawOf(
	context: ExperimentContext,
	version: HeldVersion,
): { line: string; dollars: number } {
	const { tries, labs } = context.records;
	const requests = [...version.cases.values()];
	// a tag that holds every case, the one with the fewest labs: each lab of it that has the version sends it
	const [tagged] = (labs.get(requests[0]?.lab ?? "")?.tags ?? [])
		.map((tag) => ({ tag, held: labs.tagged(tag).map(({ name }) => name) }))
		.filter(({ held }) => requests.every(({ lab }) => held.includes(lab)))
		.sort((one, other) => one.held.length - other.held.length);
	// none holds them all: the version alone sends every lab that has it, never one case
	const sent = tagged
		? tagged.held.map((lab) => ({ lab, name: requestOf(version, lab) }))
		: [...version.caseOfLab.keys()].map((lab) => ({
				lab,
				name: requestOf(version, lab),
			}));
	const names = sent.flatMap(({ name }) => name ?? []);
	const costs = names
		.flatMap((name) => tries.ofVariant(name))
		.flatMap((each) => (each.kind === "try" ? (each.cost ?? []) : []));
	const mean = costs.reduce((sum, cost) => sum + cost, 0) / (costs.length || 1);
	return {
		line: gbenchLine(
			"resend",
			...(tagged ? ["--tag", tagged.tag] : []),
			"--version",
			version.address,
			"--n",
			`${TRIES}`,
		),
		dollars: mean * TRIES * names.length,
	};
}

/** The line that sends the original under the experiment, one answer at least where it has its free ones already. */
export function firstDraw(context: ExperimentContext): string {
	const lab = context.records.labs
		.list()
		.find((each) => !each.error && context.records.variants.get(each.name));
	if (!lab) return "gbench resend --help";
	const held = context.records.tries.answeredOf(lab.name).count;
	const [tag] = lab.tags;
	return tag
		? gbenchLine(
				"resend",
				...["--tag", tag, "--n", `${Math.max(TRIES, held + 1)}`, "--missing"],
			)
		: gbenchLine("resend", `v:${lab.name}`);
}

/** A verdict takes as many answers a case, on most cases. */
export const ANSWERS_LEAST = 2;

/** The draws of the versions that lack answers for a verdict, what is spent left out. */
export const drawsOf = (
	context: ExperimentContext,
	versions: readonly HeldVersion[],
	spent: ReadonlySet<string> = new Set(),
): ReturnType<typeof drawOf>[] =>
	versions
		.filter(({ cases }) => {
			const lacking = [...cases.values()].filter(
				({ name }) =>
					context.records.tries
						.ofVariant(name)
						.filter(
							(each) =>
								each.kind === "try" &&
								each.status === "answered" &&
								!spent.has(`v:${name}/t:${each.n}`),
						).length < ANSWERS_LEAST,
			);
			return lacking.length * 2 >= cases.size;
		})
		.map((version) => drawOf(context, version));
