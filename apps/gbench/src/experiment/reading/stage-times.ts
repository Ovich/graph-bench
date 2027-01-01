// When each stage of the track started and ended, and how long the one under way has left, from the times its records hold
// (T149, T150): a replay's sample its time in and how long it took, a judge's answer when it was read in, judge files when
// they were drawn. A time the records lack (older ones) is left out, never guessed.

import {
	type ExperimentStage,
	keptBefore,
	replayCountText,
	type StageTimes,
	type VersionProgress,
} from "@graph-bench/contracts";
import { oncePerAnswers } from "../../compare/reading";
import { answersNameOf } from "../../compare/reading/judges-answers";
import { localTimeText } from "../../lib/local-time";
import type {
	ComparisonRecord,
	ExperimentRecord,
	RecordsReader,
} from "../../records/reader";
import type { heldReplays } from "./held-replays";
import { paceWordsOf, timeLeftOf } from "./stage-pace";
import { WorkNow } from "./work-now";

/** A stage's items in, each when it came in, and when it started; none where its records have no time. */
export interface StageTimed {
	/** When the stage did, where what it counts now began later: the judging of what confirms a version. */
	stageFrom?: number;
	startedAt?: number;
	doneAt: number[];
	/** Judging, whose items in are answers: those to come, where its count is of replays. */
	answersToGo?: number;
	/** Replays reused from an earlier experiment: in before this one opened, none of its time (D2-6). */
	reused?: number;
	/** The first sent of them all and the last in, those reused too. */
	everSent?: { from: number; to: number };
}

/**
 * The replays' times: each this experiment sent, from its first sent; one reused from another experiment came in before
 * this one opened and is none of its stage's time.
 */
export function replaysTimedOf(
	records: RecordsReader,
	{ opened }: Pick<ExperimentRecord, "opened">,
	held: readonly Pick<ReturnType<typeof heldReplays>[number], "sampleId">[],
): StageTimed {
	const all = records.samples.headsNamed(held.map(({ sampleId }) => sampleId));
	const own = all.filter(({ at }) => at >= opened);
	const doneAt = own.map(({ at }) => Date.parse(at)).sort((a, b) => a - b);
	const sentAtOf = (them: typeof all) =>
		them.map(({ at, ms }) => Date.parse(at) - ms);
	const sentAt = sentAtOf(own);
	const reused = held.length - own.length;
	return {
		...(all.length
			? {
					everSent: {
						from: Math.min(...sentAtOf(all)),
						to: Math.max(...all.map(({ at }) => Date.parse(at))),
					},
				}
			: {}),
		...(sentAt.length ? { startedAt: Math.min(...sentAt) } : {}),
		doneAt,
		...(reused ? { reused } : {}),
	};
}

/**
 * A version's start: its line's, until the first replay it sent, the original's beside it among them. Until one of its own
 * is in, that is told by the line at work on it, `atWork`.
 */
export function startTimesOf(
	own: StageTimed | undefined,
	beside: StageTimed | undefined,
	linesBegan: readonly number[],
	atWork?: Pick<
		NonNullable<ReturnType<typeof WorkNow.began>>,
		"recordedAt" | "sentAt"
	>,
): ExperimentStage["start"] {
	const sentAt = own?.startedAt;
	if (sentAt === undefined)
		return (
			atWork && {
				startedAt: iso(atWork.recordedAt),
				...(atWork.sentAt === undefined ? {} : { endedAt: iso(atWork.sentAt) }),
			}
		);
	const began = linesBegan.findLast((at) => at <= sentAt);
	if (began === undefined) return undefined;
	const besideAt = beside?.startedAt ?? sentAt;
	return {
		startedAt: iso(began),
		endedAt: iso(besideAt < began ? sentAt : Math.min(besideAt, sentAt)),
	};
}

/** When each item its judges answered was first read in. */
const answeredAt = oncePerAnswers((setup, judgements): readonly number[] => {
	const names = new Set(
		setup.files.filter((file) => !file.reused).map(answersNameOf),
	);
	const firstIn = new Map<string, number>();
	for (const { from, item, at } of judgements) {
		const key = `${from}\n${item}`;
		if (!at || !names.has(from) || firstIn.has(key)) continue;
		firstIn.set(key, Date.parse(at));
	}
	return [...firstIn.values()];
});

/** Judging's times: from its judge files drawn, each item its judge answered when first read in. */
export function judgingTimedOf(
	records: RecordsReader,
	drawn: readonly ComparisonRecord[],
): StageTimed {
	if (!drawn.length) return { doneAt: [] };
	const doneAt = drawn.flatMap((each) => answeredAt(records, each));
	return {
		startedAt: Math.min(...drawn.map(({ at }) => Date.parse(at))),
		doneAt: doneAt.sort((a, b) => a - b),
	};
}

/** The names the track's boxes carry: a version's first is of the side it is judged against. */
export const stageNameOf = (
	at: StageTimes["at"],
	version: string,
	against = "original",
): string =>
	at === 1
		? `${against} replays`
		: at === 2
			? `${version} replays`
			: at === 3
				? "judging"
				: "confirmation";

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * A stage as the API carries it: its start, its end once all in, and while under way its time left and how it was told;
 * with what its words add after its count then: `, about 4 min left`.
 */
export function stageTimesOf(
	{
		at,
		name,
		doing,
		done,
		of,
		timed,
		sum,
		lineBegan,
		linesBegan = [],
		besideFrom,
	}: Pick<StageTimes, "at" | "name" | "done" | "of" | "sum"> & {
		doing: VersionProgress["doing"];
		timed: StageTimed;
		/** The original's replays beside a version: when that version was first asked, ISO. */
		besideFrom?: string | undefined;
		/** The line at work on it, when it began (D4-2: its estimate stale as of the later of that and its last in; V8-8: its pace its own). */
		lineBegan?: { at: number; recordedAt: number } | undefined;
		/** When each line that replayed began, by the records' clock: a stage done over several says so (V8-8). */
		linesBegan?: readonly number[];
	},
	isUnderway: boolean,
): { times: StageTimes; paceWords: string } {
	const isAllIn = of > 0 && done >= of;
	const lastAt = timed.doneAt.at(-1);
	const startedAt = timed.stageFrom ?? timed.startedAt;
	// V8-8: begun on an earlier line (some of it in before this one began), its time so far is this line's, the earlier named
	const lineStartedAt =
		isUnderway &&
		lineBegan &&
		timed.doneAt.some((at) => at < lineBegan.recordedAt)
			? // its replays come first: its judging starts later than the line does
				Math.max(lineBegan.recordedAt, at === 3 ? (timed.startedAt ?? 0) : 0)
			: undefined;
	const lines =
		isAllIn && startedAt !== undefined && lastAt !== undefined
			? 1 +
				linesBegan.filter((began) => began > startedAt && began <= lastAt)
					.length
			: 1;
	const { everSent } = timed;
	const isReused =
		isAllIn &&
		everSent &&
		((timed.reused ?? 0) >= of ||
			(besideFrom !== undefined && everSent.to < Date.parse(besideFrom)));
	const left =
		isUnderway && !isAllIn
			? timeLeftOf({
					startedAt: timed.startedAt ?? lastAt ?? 0,
					doneAt: timed.doneAt,
					...(doing === "judging"
						? {
								unit: "answer" as const,
								toGo: timed.answersToGo ?? 0,
								replaysToGo: of - done,
							}
						: { unit: "replay" as const, toGo: of - done }),
					...(lineBegan
						? {
								lineBeganAt: lineBegan.at,
								lineRecordedAt: lineBegan.recordedAt,
							}
						: {}),
				})
			: undefined;
	return {
		times: {
			at,
			name,
			done,
			of,
			...(startedAt === undefined ? {} : { startedAt: iso(startedAt) }),
			...(isAllIn && lastAt !== undefined ? { endedAt: iso(lastAt) } : {}),
			...(timed.reused ? { reused: timed.reused } : {}),
			...(isReused ? { reusedFrom: iso(everSent.from) } : {}),
			...(left ? { left: { words: left.words, how: left.how } } : {}),
			...(lineStartedAt === undefined
				? {}
				: { lineStartedAt: iso(lineStartedAt) }),
			...(lines > 1 ? { lines } : {}),
			...(sum ? { sum } : {}),
		},
		paceWords: left ? paceWordsOf(left) : "",
	};
}

/** T150: a try or start line's time left, told from its versions' replays in the records, as the stage tells its own. */
export function linePaceWordsOf(
	records: RecordsReader,
	n: number,
	versions: readonly string[],
	toGo: number,
): string {
	const experiment = records.experiments.get(n);
	if (!experiment) return "";
	const lineBegan = WorkNow.began(records);
	const timed = replaysTimedOf(
		records,
		experiment,
		records.experiments
			.held(n)
			.filter(({ version }) => versions.includes(version)),
	);
	const left = timeLeftOf({
		startedAt: timed.startedAt ?? 0,
		doneAt: timed.doneAt,
		toGo,
		unit: "replay",
		...(lineBegan
			? { lineBeganAt: lineBegan.at, lineRecordedAt: lineBegan.recordedAt }
			: {}),
	});
	return paceWordsOf(left);
}

/** `under a minute`, `21 min`, `1 h 5 min`: how long a stage took, or has so far. */
export function durationWords(ms: number): string {
	const minutes = Math.round(ms / 60_000);
	if (minutes < 1) return "under a minute";
	return minutes < 60
		? `${minutes} min`
		: `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

/** `23:12`: the machine's local time to the minute. */
const clockOf = (iso: string) => localTimeText(iso).slice(11);

/** The stage under way, when its records time its start: what the bare status and show say of it. */
const underwayOf = (
	times: readonly StageTimes[] | undefined,
): (StageTimes & { startedAt: string }) | undefined => {
	const last = times?.at(-1);
	return last?.left && last.startedAt
		? (last as StageTimes & { startedAt: string })
		: undefined;
};

/** V8-8: when the time so far of a stage under way counts from: this line's start where it began on an earlier one. */
const soFarFrom = ({
	startedAt,
	lineStartedAt,
}: StageTimes & { startedAt: string }): string => lineStartedAt ?? startedAt;

/** ` · 21 min so far`: the bare status's words for the stage under way; nothing when its start is not recorded. */
export function soFarWords(
	times: readonly StageTimes[] | undefined,
	now = Date.now(),
): string {
	const underway = underwayOf(times);
	return underway
		? ` · ${durationWords(now - Date.parse(soFarFrom(underway)))} so far`
		: "";
}

/**
 * A stage's line in show (T149, T150): `original replays · done · 4 min · from 23:12`; under way `v3 replays · 38 of 57 ·
 * 21 min so far · since 23:28 · about 15 min left: 19 replays to go at 1.3 a minute (the last 5 min)`. V8-8: begun on an
 * earlier line, `· begun 23:12 on an earlier line` after this line's time; done over several, `over 3 lines · from 23:12
 * to 23:40`, never one duration across them. A time the records lack is not said.
 */
export function stageTimeLine(times: StageTimes, now = Date.now()): string {
	const { at, name, done, of, startedAt, endedAt, left, lines } = times;
	if (of > 0 && done >= of)
		return [
			`${name} · done`,
			...(startedAt && endedAt && lines
				? [
						`over ${lines} lines`,
						`from ${clockOf(startedAt)} to ${clockOf(endedAt)}`,
					]
				: [
						...(startedAt && endedAt
							? [durationWords(Date.parse(endedAt) - Date.parse(startedAt))]
							: []),
						...(startedAt ? [`from ${clockOf(startedAt)}`] : []),
					]),
		].join(" · ");
	const from = startedAt && soFarFrom({ ...times, startedAt });
	const kept = at === 3 ? 0 : keptBefore(times.waves);
	return [
		`${name} · ${kept ? replayCountText(done, of, kept) : `${done} of ${of}${at === 3 ? " replays judged" : ""}`}`,
		...(startedAt && from && left
			? [
					`${durationWords(now - Date.parse(from))} so far`,
					`since ${clockOf(from)}`,
					...(times.lineStartedAt
						? [`begun ${clockOf(startedAt)} on an earlier line`]
						: []),
				]
			: startedAt
				? [`from ${clockOf(startedAt)}`]
				: []),
		...(left ? [`${left.words}: ${left.how}`] : []),
	].join(" · ");
}
