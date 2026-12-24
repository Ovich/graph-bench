// Whether what confirms a version bears out what it was confirmed for: its verdicts on cases it was not made on, held
// against those that made it worth confirming.
import { type CriterionVerdict, standingWordOf } from "@graph-bench/contracts";

export interface Confirmation {
	isConfirmed: boolean;
	why: string;
}

const namesOf = (verdicts: readonly CriterionVerdict[]) =>
	[...new Set(verdicts.map(({ reading }) => reading))].join(", ");

/** C3-6: guards beside a confirmation, as their rows read: those that can't tell never said held. */
function guardsText(guards: readonly CriterionVerdict[]): string {
	const open = guards.filter((each) => standingWordOf(each) === "can't tell");
	const held = guards.filter((each) => !open.includes(each));
	return [
		...(held.length ? [`held: ${namesOf(held)}`] : []),
		...(open.length ? [`can't tell: ${namesOf(open)}`] : []),
	]
		.map((each) => ` · ${each}`)
		.join("");
}

/**
 * Confirmed when one of the questions it rested on, those it was to win (the ones it was better on; every one, when it was
 * on none), is better again, none of them worse or with nothing to read. A question that must not worsen is never rested on
 * (T72): it held, or it got worse, and then nothing is confirmed. Another that got worse is said beside it. Where nothing was
 * asked that can be won, it is confirmed when every one held.
 */
export function confirmationOf(
	kept: readonly CriterionVerdict[],
	found: readonly CriterionVerdict[],
): Confirmation {
	const aims = kept.filter(({ guardrail }) => guardrail === undefined);
	const better = aims.filter(({ standing }) => standing === "better");
	const restedOn = new Set(
		(better.length ? better : aims).map(({ reading }) => reading),
	);
	const onIt = found.filter(({ reading }) => restedOn.has(reading));
	const is = (standing: CriterionVerdict["standing"]) =>
		onIt.filter((each) => each.standing === standing);
	const guards = found.filter(({ guardrail }) => guardrail !== undefined);
	const gotWorse = guards.filter(
		(each) => each.guardrail === "breached" || standingWordOf(each) === "worse",
	);
	if (gotWorse.length)
		return { isConfirmed: false, why: `got worse: ${namesOf(gotWorse)}` };
	const worse = is("worse");
	if (worse.length)
		return { isConfirmed: false, why: `worse: ${namesOf(worse)}` };
	const empty = found.filter((each) => !each.n && !each.answered.of);
	if (empty.length)
		return { isConfirmed: false, why: `nothing to read: ${namesOf(empty)}` };
	const unread = guards.filter((each) => each.guardrail === "not checked");
	const unsaid = [...unread, ...is("nothing to read")];
	if (unsaid.length)
		return {
			isConfirmed: false,
			why: `nothing to read on any case: ${namesOf(unsaid)}`,
		};
	if (!aims.length) {
		const open = found.filter((each) => standingWordOf(each) === "can't tell");
		return open.length
			? { isConfirmed: false, why: `can't tell: ${namesOf(open)}` }
			: { isConfirmed: true, why: `held: ${namesOf(found)}` };
	}
	const again = is("better");
	const elsewhere = found.filter(
		({ reading, standing, guardrail }) =>
			guardrail === undefined && standing === "worse" && !restedOn.has(reading),
	);
	return again.length
		? {
				isConfirmed: true,
				why: `better${better.length ? " again" : ""}: ${namesOf(again)}${elsewhere.length ? `; worse: ${namesOf(elsewhere)}` : ""}${guardsText(guards)}`,
			}
		: {
				isConfirmed: false,
				why: `no clear difference: ${[...restedOn].join(", ")}`,
			};
}
