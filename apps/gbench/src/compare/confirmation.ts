// Whether what confirms a version bears out what it was confirmed for: its verdicts on cases it was not made on, held
// against those that made it worth confirming.
import {
	type CriterionVerdict,
	type Decision,
	replaysWentWords,
	type StandingWord,
	scoreRangeWordsOf,
	standingWordOf,
} from "@graph-bench/contracts";

export interface Confirmation {
	kind: Decision["kind"];
	why: string;
}

const namesOf = (verdicts: readonly CriterionVerdict[]) =>
	[...new Set(verdicts.map(({ reading }) => reading))].join(", ");

const named = (
	what: string,
	verdicts: readonly CriterionVerdict[],
): string[] => (verdicts.length ? [`${what}: ${namesOf(verdicts)}`] : []);

/** Nothing of it counts: no case had it to read, or none was drawn. */
const isUnread = ({ standing, n, answered }: CriterionVerdict): boolean =>
	standing === "nothing to read" || (!n && !answered.of);

const reading =
	(word: StandingWord) =>
	(verdict: CriterionVerdict): boolean =>
		!isUnread(verdict) && standingWordOf(verdict) === word;

/** `kind: worse 2 · same 3 · better 4 · 9 replays · score +11, interval −20 to +36`. */
const numbersOf = (verdict: CriterionVerdict): string =>
	`${verdict.reading}: ${
		[verdict.went && replaysWentWords(verdict.went), scoreRangeWordsOf(verdict)]
			.filter(Boolean)
			.join(" · ") || "no answer yet"
	}`;

/**
 * By the criteria it rested on, those it was to be better on (the ones it was better on when tried; every one, when it was on
 * none): one worse, it is not confirmed; else one better, it is; else it can't be told. One that must not get worse is never
 * rested on (T72): it is named beside, whatever it reads, and changes no word (runs-cases-waves#D42). Where the rubric has
 * those alone, they decide: one worse, all of them better or the same, or can't tell.
 */
export function confirmationOf(
	kept: readonly CriterionVerdict[],
	found: readonly CriterionVerdict[],
): Confirmation {
	const aims = kept.filter(({ guardrail }) => !guardrail);
	const better = aims.filter(({ standing }) => standing === "better");
	const restedOn = new Set(
		(better.length ? better : aims).map((each) => each.reading),
	);
	const isMain = (each: CriterionVerdict) =>
		!aims.length || restedOn.has(each.reading);
	const main = found.filter(isMain);
	const others = found.filter((each) => !isMain(each));
	const guards = others.filter(({ guardrail }) => guardrail);
	const beside = [
		...named("worse", others.filter(reading("worse"))),
		...named("nothing to read", [...main, ...guards].filter(isUnread)),
	];
	const worse = main.filter(reading("worse"));
	if (worse.length)
		return {
			kind: "not confirmed",
			why: [...named("worse", worse), ...beside].join(" · "),
		};
	const again = main.filter(reading("better"));
	const open = main.filter(
		(each) => isUnread(each) || reading("can't tell")(each),
	);
	if (aims.length ? !again.length : open.length || !main.length)
		return {
			kind: "can't tell",
			why: [
				...(aims.length ? main : open)
					.filter((each) => !isUnread(each))
					.map((each) =>
						reading("same")(each)
							? `same: ${numbersOf(each)}`
							: numbersOf(each),
					),
				// asked of none of these cases, its rubric another by then
				...(main.length
					? []
					: [`nothing to read: ${[...restedOn].join(", ")}`]),
				...beside,
			].join(" · "),
		};
	return {
		kind: "confirmed",
		why: [
			...(aims.length
				? named(better.length ? "better again" : "better", again)
				: named("held", main)),
			...beside,
			...named(
				"held",
				guards.filter(
					(each) => reading("better")(each) || reading("same")(each),
				),
			),
			...named("can't tell", guards.filter(reading("can't tell"))),
		].join(" · "),
	};
}
