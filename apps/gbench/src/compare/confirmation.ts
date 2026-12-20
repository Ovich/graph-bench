// Whether what confirms a version bears out what it was confirmed for: its verdicts on cases it was not made on, held
// against those that made it worth confirming.
import { type CriterionVerdict, standingWordOf } from "@graph-bench/contracts";

export interface Confirmation {
	isConfirmed: boolean;
	why: string;
}

const namesOf = (verdicts: readonly CriterionVerdict[]) =>
	[...new Set(verdicts.map(({ reading }) => reading))].join(", ");

/**
 * Confirmed when one of the questions it rested on (those it was better on; every one, when it was on none) is better
 * again, none of them worse or on too few cases, and every one that must not worsen was read, none breached. Another that
 * got worse is said beside it. Where nothing was asked that can be won, it is confirmed when no loss is seen on any.
 */
export function confirmationOf(
	kept: readonly CriterionVerdict[],
	found: readonly CriterionVerdict[],
): Confirmation {
	const better = kept.filter(({ standing }) => standing === "better");
	const restedOn = new Set(
		(better.length ? better : kept).map(({ reading }) => reading),
	);
	const onIt = found.filter(({ reading }) => restedOn.has(reading));
	const is = (standing: CriterionVerdict["standing"]) =>
		onIt.filter((each) => each.standing === standing);
	const breached = found.filter((each) => each.guardrail === "breached");
	const unread = found.filter((each) => each.guardrail === "not checked");
	const bad = [...breached, ...is("worse")];
	if (bad.length) return { isConfirmed: false, why: `worse: ${namesOf(bad)}` };
	const empty = found.filter((each) => !each.n && !each.answered.of);
	if (empty.length)
		return { isConfirmed: false, why: `nothing to read: ${namesOf(empty)}` };
	const short = [...unread, ...is("too few cases")];
	if (short.length)
		return {
			isConfirmed: false,
			why: `too few conversations to say: ${namesOf(short)}`,
		};
	if (kept.every(({ guardrail }) => guardrail !== undefined)) {
		const open = found.filter((each) => standingWordOf(each) === "can't tell");
		return open.length
			? { isConfirmed: false, why: `can't tell: ${namesOf(open)}` }
			: { isConfirmed: true, why: `no loss seen: ${namesOf(found)}` };
	}
	const again = is("better");
	const elsewhere = found.filter(
		({ reading, standing }) => standing === "worse" && !restedOn.has(reading),
	);
	return again.length
		? {
				isConfirmed: true,
				why: `better${better.length ? " again" : ""}: ${namesOf(again)}${elsewhere.length ? `; worse: ${namesOf(elsewhere)}` : ""}`,
			}
		: {
				isConfirmed: false,
				why: `no clear difference: ${[...restedOn].join(", ")}`,
			};
}
