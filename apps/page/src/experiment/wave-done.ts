// What the head's line says once a version's wave is judged and nothing goes on: what it came to, on how many of the cases,
// and what would tell more. It suggests, nothing starts by itself (runs-cases-waves#D35).
import {
	type OverviewExperiment,
	type OverviewVerdict,
	type OverviewVersion,
	questionWordOf,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { casesIn } from "./case-cover";
import { FIRST_WAVE, moreCasesOf } from "./more-cases";

/** The version judged last. */
const judgedLast = ({ versions, comparisons }: OverviewExperiment) =>
	versions
		.flatMap((version) => {
			const its = comparisons.find(({ n }) => n === version.result);
			return its?.judgedAt && !version.original && !version.earlierQuestions
				? [{ version, judgedAt: its.judgedAt, verdicts: its.verdicts }]
				: [];
		})
		.reduce<
			| {
					version: OverviewVersion;
					judgedAt: string;
					verdicts: OverviewVerdict[];
			  }
			| undefined
		>(
			(last, each) => (last && last.judgedAt >= each.judgedAt ? last : each),
			undefined,
		);

export interface WaveDone {
	version: string;
	what: string;
	rest: string;
	/** What the agent could be told, for more cases. */
	sentence?: string;
}

export function waveDone(experiment: OverviewExperiment): WaveDone | undefined {
	const last = judgedLast(experiment);
	const { stands = [] } = last?.version ?? {};
	const judged = casesIn(stands, "judged");
	if (!last || !judged) return undefined;
	const { name, against } = last.version;
	const than = against ? ` than ${against}` : "";
	const beside = against ? ` against ${against}` : "";
	const words = last.verdicts.map(questionWordOf);
	const [better, worse] = (["better", "worse"] as const).map(
		(word) => words.filter((each) => each === word).length,
	) as [number, number];
	const [isBetter, isWorse] = [better > 0, worse > 0];
	const open = casesIn(stands, "not tried");
	const left = casesIn(stands, "not judged");
	const isFirstLook = judged < FIRST_WAVE;
	const on =
		judged === stands.length
			? judged === 1
				? "on the one case"
				: `on all ${judged} cases`
			: `on ${judged} of ${countOf(stands.length, "case")}`;
	const what = isFirstLook
		? `${name}${beside} ${on}, a first look`
		: isBetter && isWorse
			? `${name} is better${than} on ${better} ${better === 1 ? "criterion" : "criteria"} and worse on ${worse}, ${on}`
			: isBetter
				? `${name} is better${than}, ${on}`
				: isWorse
					? `${name} is worse${than}, ${on}`
					: `${name}${beside} ${on}, no clear gain`;
	const isGain = isBetter && !isWorse;
	const others = open === 1 ? "the other case" : `the other ${open} cases`;
	const rest = [
		left ? `${countOf(left, "case")} not judged yet.` : "",
		open && (isFirstLook || isGain)
			? `${countOf(open, "case")} not tried.`
			: "",
		!open
			? ""
			: isFirstLook
				? open > FIRST_WAVE
					? "About six more would tell if it holds."
					: `${open === 1 ? "It" : "They"} would tell if it holds.`
				: isGain
					? `${open === 1 ? "It" : "They"} would tell how firm that is.`
					: `Next: another version, or ${name} on ${others}.`,
	]
		.filter(Boolean)
		.join(" ");
	const sentence = moreCasesOf(experiment, last.version)?.sentence;
	return {
		version: name,
		what: `Done: ${what}.`,
		rest,
		...(sentence ? { sentence } : {}),
	};
}
