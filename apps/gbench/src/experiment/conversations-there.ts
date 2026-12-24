// An experiment's conversations as the page shows them: those recorded for it, how many its versions ran on, and each with
// its replays while the original stands alone.
import type {
	ConversationThere,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { Cases, conversationsPlayed } from "../cases";
import type { ExperimentRecord, Records } from "../records";
import { originalIn, samplesOf } from "./experiment-state";
import { casesDrawn, wantedOf } from "./waves";

type Shown = Pick<OverviewExperiment, "recorded" | "conversations">;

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
	const { setup, opened, ended } = experiment;
	const { workOn, cases } = setup.file.read;
	const there = conversationsPlayed(records, workOn, cases, {
		openedAt: opened,
		...(ended ? { endedAt: ended } : {}),
	});
	const casesOf = Map.groupBy(
		Cases.named(records, casesDrawn(setup)),
		Cases.conversationOf,
	);
	const recorded = new Set([...there.map(({ id }) => id), ...casesOf.keys()])
		.size;
	if (setup.versions.length > 1) return { recorded };
	const original = originalIn(records, experiment);
	const wanted = wantedOf(setup, original);
	const done = Map.groupBy(
		samplesOf(records, experiment.n, original),
		({ caseName }) => caseName,
	);
	return {
		recorded,
		conversations: there.map((each): ConversationThere => {
			const names = (casesOf.get(each.id) ?? []).map(({ name }) => name);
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
