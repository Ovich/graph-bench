// What more could be done with a version tried on some of the cases alone: the same version on more of them. The page starts
// nothing: its button copies the sentence for the agent (runs-cases-waves#D37, #D35).
import type {
	OverviewExperiment,
	OverviewVersion,
	PerCase,
} from "@graph-bench/contracts";
import { estimateOf } from "../lib/amount-words";
import { CopyForAgent } from "./agent-ask";
import { casesIn, casesUnjudged } from "./case-cover";
import { useExperimentsInstance } from "./instance-context";
import { standsOnRuns } from "./listed-cases";
import { workIn } from "./now-doing";
import "./more-cases.css";

/** What a first wave comes up to: with fewer judged, six more are offered. */
export const FIRST_WAVE = 6;

interface Offer {
	/** `Run v1 on more cases`. */
	head: string;
	/** Why, and what it takes. */
	why: string;
	/** What the agent is told, with no full stop. */
	sentence: string;
}

const MINUTE = 60_000;
const lastsWords = (ms: number): string => {
	const minutes = Math.round(ms / MINUTE);
	if (!minutes) return "under a minute";
	if (minutes === 1) return "about a minute";
	return minutes < 100
		? `about ${minutes} minutes`
		: `about ${Math.round(minutes / 60)} hours`;
};

/** `about a minute and $0.01`, told from what a case of it took so far; none while that isn't known. */
const takesWords = (perCase: PerCase | undefined, count: number) =>
	perCase &&
	`${[
		lastsWords(perCase.ms * count),
		...(perCase.dollars ? [estimateOf(perCase.dollars * count)] : []),
	].join(" and ")}`;

const capital = (words: string) =>
	`${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/** None while a line is at work on any version, before it is judged on any case, and once it is on all. */
export function moreCasesOf(
	experiment: Pick<OverviewExperiment, "phase" | "stage" | "now" | "everyCase">,
	{ name, original, stands: every, perCase }: OverviewVersion,
): Offer | undefined {
	const { phase, stage, everyCase } = experiment;
	const stands = standsOnRuns(every ?? [], everyCase);
	const judged = casesIn(stands, "judged");
	const left = casesUnjudged(stands);
	const open = casesIn(stands, "not tried");
	// those that confirm it are in another list: it ran on them too
	const all = stands.length + casesIn(every ?? [], "in another comparison");
	if (original || phase !== "running" || workIn(experiment) || !judged)
		return undefined;
	if (!open)
		return left && !stage?.halt
			? {
					head: `Judge ${name} on ${left} more ${left === 1 ? "case" : "cases"}`,
					why: `Asked of ${name}, and not judged yet.`,
					sentence: `Judge ${name} on ${left} more ${left === 1 ? "case" : "cases"}`,
				}
			: undefined;
	const isSix = judged < FIRST_WAVE && open > FIRST_WAVE;
	const count = isSix ? FIRST_WAVE : open;
	const more = isSix
		? "six more"
		: `the other ${open === 1 ? "" : `${open} `}`.trim();
	const takes = takesWords(perCase, count);
	return {
		head: isSix
			? `Run ${name} on more cases`
			: `Run ${name} on ${more} ${count === 1 ? "case" : "cases"}`,
		why: `${name} has run on ${all - open - left} of your ${all} cases.${takes ? ` ${capital(more)} ${count === 1 ? "takes" : "take"} ${takes}.` : ""}`,
		sentence: `Run ${name} on ${more} ${count === 1 ? "case" : "cases"} and judge ${count === 1 ? "it" : "them"}`,
	};
}

/** What is copied: the sentence, then where, as `gbench show` takes it. */
export function useAskFor(
	{ n }: Pick<OverviewExperiment, "n">,
	version?: string,
): (sentence: string) => string {
	const project = useExperimentsInstance()?.project.name;
	return (sentence) =>
		// before there is an experiment, it names none
		!n
			? sentence
			: project
				? `${sentence}: gbench://${project}/exp:${n}${version ? `/${version}` : ""}`
				: `${sentence}.`;
}

export function MoreCases(props: {
	experiment: OverviewExperiment;
	version: OverviewVersion;
}) {
	const { experiment, version } = props;
	const askFor = useAskFor(experiment, version.name);
	const offer = moreCasesOf(experiment, version);
	if (!offer) return null;
	return (
		<div className="more-cases" data-component="MoreCases">
			<div>
				<b>{offer.head}</b>
				<span>{offer.why}</span>
				<span className="tell">
					Tell your agent: <q>{offer.sentence}.</q>
				</span>
			</div>
			<CopyForAgent sentence={askFor(offer.sentence)} />
		</div>
	);
}
