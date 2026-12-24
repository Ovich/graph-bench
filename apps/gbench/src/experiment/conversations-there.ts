// An experiment's conversations as the page and `show` say them: those recorded for it, how many its versions ran on, and each with
// its replays while the original stands alone.
import type {
	CaseRecorded,
	ConversationThere,
	OverviewExperiment,
} from "@graph-bench/contracts";
import {
	type CasePlace,
	casePlaceOf,
	casesRecorded,
	conversationsPlayed,
	conversationsThere,
	inOrderRecorded,
	lackingTexts,
	playingStretch,
} from "../cases";
import { type ExperimentRecord, Records } from "../records";
import {
	casesFoundOf,
	casesThere,
	noCaseNext,
	untaggedWhy,
} from "./cases-picked";
import { originalIn, samplesOf } from "./experiment-state";
import { casesAskedOf, casesUsed, wantedOf } from "./waves";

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

export interface CaseSoFar {
	case: string;
	/** Absent once its record is gone. */
	recorded?: CaseRecorded;
}

/** Every case the original was asked to run on or can be, one a conversation, in the order they came. */
export const casesSoFar = (
	records: Records,
	experiment: ExperimentRecord,
): CaseSoFar[] =>
	records.keptUntilChanged(
		`cases so far of exp:${experiment.n}`,
		() => {
			const context = { records, folder: records.project.folder };
			const original = originalIn(records, experiment);
			const names = [
				...new Set([
					...casesAskedOf(experiment.setup, original),
					...casesThere(context, experiment, original).order,
				]),
			];
			const places = placesOf(records, experiment, names);
			const recorded = casesRecorded(records, [...places.values()]);
			return names
				.map((name) => ({ name, startedAt: places.get(name)?.startedAt }))
				.sort(inOrderRecorded)
				.map(({ name }): CaseSoFar => {
					const its = recorded.get(name);
					return { case: name, ...(its ? { recorded: its } : {}) };
				});
		},
		experiment.ended ? "experiments" : "records",
	);

/** Them as the overview names them. */
export const everyCaseOf = (
	records: Records,
	experiment: ExperimentRecord,
): Pick<OverviewExperiment, "everyCase"> => {
	const its = casesSoFar(records, experiment);
	return its.length
		? {
				everyCase: its.map(({ case: name, recorded }) => ({
					case: name,
					...(recorded ? { opens: recorded.opens } : {}),
				})),
			}
		: {};
};

/** Where these cases were taken: one no line asked for yet is read whole from its run, once, as a run over never changes. */
function placesOf(
	records: Records,
	experiment: ExperimentRecord,
	names: readonly string[],
): Map<string, CasePlace> {
	const read = Records.memoryOf(
		records,
		"places of cases not asked for",
		() => new Map<string, CasePlace>(),
	);
	const keyOf = (name: string) => `${experiment.n}/${name}`;
	const pinned = new Map(
		names.flatMap((name): [string, CasePlace][] => {
			const found = records.cases.get(name);
			return found ? [[name, casePlaceOf(found)]] : [];
		}),
	);
	const unread = names.filter(
		(name) => !pinned.has(name) && !read.has(keyOf(name)),
	);
	if (unread.length)
		for (const each of casesFoundOf(
			{ records, folder: records.project.folder },
			experiment,
			unread,
		).cases)
			read.set(keyOf(each.name), casePlaceOf(each));
	return new Map(
		names.flatMap((name): [string, CasePlace][] => {
			const place = pinned.get(name) ?? read.get(keyOf(name));
			return place ? [[name, place]] : [];
		}),
	);
}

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
		: playingStretch(
				records,
				setup.file.read,
				{ openedAt: experiment.opened },
				new Set(listed.map(({ run }) => run)),
			);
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
