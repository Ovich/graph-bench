// One experiment, whole, read at its own address (page-apart#D5), whether the list is in or not: the first time it opens, its
// head from the list and what is read below; opened again, what was last read of it stands until the next answer.
import type {
	ExperimentListed,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { type ReactNode, type RefObject, useEffect } from "react";
import { Loading } from "../lib/loading";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import { everyVersionOf } from "./every-version";
import { Crumbs, ExperimentPage } from "./experiment-page";
import { type ExperimentPlace, experimentPathOf } from "./experiment-places";

/** What an experiment answers, counted: one more at each answer that says another thing; none at a live seq alone, which any
 * command of the agent moves, a `show` too: what is read by this count is a comparison, slow while the bench works (F40). */
export interface ExperimentAnswer<Said = OverviewExperiment> {
	said: Said;
	at: number;
}

export const experimentAnswerOf = <Said,>(
	counted: ExperimentAnswer<Said> | undefined,
	said: Said,
): ExperimentAnswer<Said> =>
	counted?.said === said
		? counted
		: {
				said,
				at:
					counted && JSON.stringify(counted.said) === JSON.stringify(said)
						? counted.at
						: (counted?.at ?? 0) + 1,
			};

/** What was last read of each experiment opened, by its number. */
export type ExperimentsRead = Map<number, ExperimentAnswer>;

/** Whether an answer from before knows the version the place names: one that started since is read before it is said to be
 * missing. */
const knowsVersionOf = (
	{ version }: ExperimentPlace,
	said: OverviewExperiment,
): boolean =>
	version === undefined ||
	everyVersionOf(said).some(({ name }) => name === version);

/** Whether it holds the comparison the place names: an address may name one of another's, which only the list tells. */
const holdsComparisonOf = (
	{ comparison }: ExperimentPlace,
	{ comparisons }: OverviewExperiment,
): boolean =>
	comparison === undefined || comparisons.some(({ n }) => n === comparison);

const CRUMB = '[data-component="Crumbs"] [aria-current="page"]';

/** The keyboard on where one is, once the whole of it is there: given once, never to the head of one still being read, which
 * goes. One who went elsewhere meanwhile is left there. */
function useKeyboardOnceRead(isRead: boolean, isDue: RefObject<boolean>) {
	useEffect(() => {
		if (!isRead || !isDue.current) return;
		isDue.current = false;
		if (document.activeElement === document.body)
			document.querySelector<HTMLElement>(CRUMB)?.focus();
	});
}

export function OpenedExperiment(props: {
	n: number;
	/** What the list says of it; none while the list isn't in. */
	listed: ExperimentListed | undefined;
	/** What stands while neither the list nor its own answer says what it is. */
	unlisted: ReactNode;
	place: ExperimentPlace;
	/** The list's answers so far, each asking for this one again: once the list is in, read after it, so one that is gone is
	 * asked nothing more (sv1 #39138). */
	listAnswers: number;
	read: ExperimentsRead;
	newest: ExperimentListed | undefined;
	/** It was opened by the keyboard, which it is to have. */
	isKeyboardDue: RefObject<boolean>;
	onAddress: (address: string) => void;
}) {
	const { n, listed, place, read, newest, onAddress } = props;
	const { reading, retry } = useRetriedRead<OverviewExperiment>(
		experimentPathOf(n),
		props.listAnswers,
	);
	const isAnswered = reading !== undefined && "value" in reading;
	if (isAnswered) read.set(n, experimentAnswerOf(read.get(n), reading.value));
	const last = read.get(n);
	const answer =
		last &&
		(isAnswered || knowsVersionOf(place, last.said)) &&
		(listed || holdsComparisonOf(place, last.said))
			? last
			: undefined;
	useKeyboardOnceRead(answer !== undefined, props.isKeyboardDue);
	if (answer)
		return (
			<ExperimentPage
				experiment={answer.said}
				place={place}
				liveSeq={answer.at}
				next={
					newest && answer.said.phase !== "running" && newest.n > n
						? newest
						: undefined
				}
				onAddress={onAddress}
			/>
		);
	if (!listed) return props.unlisted;
	return (
		<div className="xp" data-testid="experiment-opening">
			<Crumbs
				steps={[
					{ name: "Experiments", onGo: () => onAddress("") },
					{ name: listed.question },
				]}
			/>
			{reading && "problem" in reading && !isNotThere(reading.problem) ? (
				<ReadProblem
					testId="experiment-problem"
					what={`exp:${n}`}
					problem={reading.problem}
					onRetry={retry}
				/>
			) : (
				<Loading what={`reading exp:${n}…`} />
			)}
		</div>
	);
}
