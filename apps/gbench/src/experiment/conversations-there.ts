// An experiment's conversations as the page and `show` say them: those recorded for it, how many its versions ran on, and each with
// its replays while the original stands alone.
import type {
	ConversationThere,
	OverviewExperiment,
} from "@graph-bench/contracts";
import {
	conversationsPlayed,
	conversationsThere,
	lackingTexts,
	playingStretch,
} from "../cases";
import type { ExperimentRecord, Records } from "../records";
import { casesFoundOf, noCaseNext, untaggedWhy } from "./cases-picked";
import { originalIn, samplesOf } from "./experiment-state";
import { casesUsed, wantedOf } from "./waves";

type Shown = Pick<
	OverviewExperiment,
	"cases" | "recorded" | "conversations" | "playing" | "noCase"
>;

/**
 * Read apart from the experiments' own tables, as what is recorded moves it: worked out again once the records changed, or
 * the experiments did for one that ended.
 */
export const conversationsOf = (
	records: Records,
	experiment: ExperimentRecord,
): Shown =>
	records.keptUntilChanged(
		`conversations of exp:${experiment.n}`,
		() => readConversations(records, experiment),
		experiment.ended ? "experiments" : "records",
	);

function readConversations(
	records: Records,
	experiment: ExperimentRecord,
): Shown {
	const { setup } = experiment;
	const { graph } = setup.file.read.workOn;
	const { listed, ...lacking } = casesFoundOf(
		{ records, folder: records.project.folder },
		experiment,
	);
	const there = conversationsPlayed(records, graph, listed);
	const casesOf = conversationsThere(records, listed, casesUsed(setup));
	const playing = experiment.ended
		? undefined
		: playingStretch(records, setup.file.read, { openedAt: experiment.opened });
	const counted = {
		cases: [...casesOf.values()].filter((names) => names.length).length,
		recorded: casesOf.size,
		...(playing ? { playing } : {}),
	};
	if (setup.versions.length > 1) return counted;
	const original = originalIn(records, experiment);
	const wanted = wantedOf(setup, original);
	const done = Map.groupBy(
		samplesOf(records, experiment.n, original),
		({ caseName }) => caseName,
	);
	const untagged = untaggedWhy(records, experiment);
	const why = [
		...lackingTexts(lacking),
		...(untagged ? [`case tags: ${untagged.fault}`] : []),
	].join("; ");
	return {
		...counted,
		...(why && !counted.recorded
			? { noCase: { why, next: noCaseNext(records, experiment, lacking) } }
			: {}),
		conversations: there.map((each): ConversationThere => {
			const names = casesOf.get(each.id) ?? [];
			const of = sum(names.map((name) => wanted.get(name) ?? 0));
			const replayed = names.map((name) =>
				Math.min(done.get(name)?.length ?? 0, wanted.get(name) ?? 0),
			);
			return {
				...each,
				cases: names,
				...(of ? { replays: { done: sum(replayed), of } } : {}),
			};
		}),
	};
}

const sum = (counts: readonly number[]) =>
	counts.reduce((total, each) => total + each, 0);
