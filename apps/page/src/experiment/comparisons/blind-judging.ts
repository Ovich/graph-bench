// A human as judge of a comparison, as the page asks the bench: the pairs to judge, which name no side, and each pick as it
// is made. The bench keeps the picks; until they finish or give up it tells nobody how the comparison ended.
import type {
	BlindAct,
	BlindJudging,
	Comparison,
} from "@graph-bench/contracts";

const pathOf = (n: number): string => `/api/comparisons/${n}/picks`;

/** A human has begun to judge it and has not finished: what it found is in no answer of the bench. */
export const isBeingJudgedByHuman = ({ human }: Comparison): boolean =>
	human !== undefined && !human.found;

export const leftToJudge = ({ human }: Comparison): number =>
	human ? human.judged.of - human.judged.count : 0;

/** The pairs opened on this page, by comparison: whoever saw how one ended is not asked about it. */
const SEEN = "gbench:pairs-seen:";
const seenOf = (n: number): number[] =>
	JSON.parse(sessionStorage.getItem(`${SEEN}${n}`) ?? "[]") as number[];
export function sawPair(n: number, pair: number): void {
	const seen = seenOf(n);
	if (!seen.includes(pair))
		sessionStorage.setItem(`${SEEN}${n}`, JSON.stringify([...seen, pair]));
}

type Answer<T> = { value: T } | { problem: string };

async function act<T>(n: number, body: BlindAct): Promise<Answer<T>> {
	try {
		const response = await fetch(pathOf(n), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		const said = (await response.json()) as T | { refused: string };
		return response.ok
			? { value: said as T }
			: { problem: (said as { refused: string }).refused };
	} catch (error) {
		return { problem: String(error) };
	}
}

/** Begins, or goes on: the same pairs then, with the picks so far. */
export const startJudging = (n: number) =>
	act<BlindJudging>(n, { act: "start", opened: seenOf(n) });
export const sendPick = (
	n: number,
	pick: Omit<Extract<BlindAct, { act: "pick" }>, "act">,
) => act<{ left: number }>(n, { act: "pick", ...pick });
export const endJudging = (n: number, how: "finish" | "giveUp") =>
	act<{ left: number }>(n, { act: how });
