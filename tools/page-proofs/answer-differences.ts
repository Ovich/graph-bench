// Where two builds' answers at one address differ (dev tooling, never shipped), each named by its path in the JSON; and
// what may: what tells one start of a bench from another, never what the records say.

import { EXPERIMENTS_LISTED } from "./page-addresses";

export interface Difference {
	/** `experiments[2].stage.words`. */
	path: string;
	was: unknown;
	is: unknown;
}

/** What two starts of one build answer differently: the route, the path in its JSON, why. */
const MAY_DIFFER: { route: RegExp; path: RegExp; why: string }[] = [
	{
		route: /^\/api\/state$/,
		path: /^instance\.(port|startedAt|version|build)$/,
		why: "the instance itself",
	},
	{
		route: /^\/api\/range\/:view$/,
		path: /^stamp$/,
		why: "what the page hands back to be told what moved: this instance's own word",
	},
	{
		route: /^\/api\/commands$/,
		path: /^\[\d+\]\.id$/,
		why: "drawn as a command is typed, the one that started the bench last; an earlier one is asked by its id",
	},
	{
		route: /^\/api\/graphs\/:graphId\/structure$/,
		path: /^from$/,
		why: "the drawing kept is given at once, its server asked beside it whether it still holds (page-apart, section 5)",
	},
];

/** What a list says of each experiment no more, since one whole has an address of its own (page-apart#D5). */
const NOT_LISTED = [
	/^experiments\[\d+\]\.(stoppedEarly|checkout|step|final|cases|spent|earlierRubrics|nextToCome|yourTurn|toLabel)$/,
	/^experiments\[\d+\]\.versions\[\d+\]\.(commit|why|against|earlierQuestions|judgedTakenOut|itself|decided|stopped|stage|waves|perCase|stands|replaysIn|inRound)$/,
	/^experiments\[\d+\]\.versions\[\d+\]\.confirming\.(stands|replaysIn|inRound)$/,
	/^experiments\[\d+\]\.comparisons\[\d+\]\.(at|a|isConfirming|verdicts|startedAt|judgedAt|tookOn|stands|replaysIn|inRound)$/,
];
const isListedNoMore = (route: string, { path, is }: Difference) =>
	route === EXPERIMENTS_LISTED &&
	is === undefined &&
	NOT_LISTED.some((each) => each.test(path));

const ISO_MOMENT = /^\d{4}-\d\d-\d\dT[\d:.]+Z$/;
const isMomentSince = (value: unknown, since: string) =>
	typeof value === "string" && ISO_MOMENT.test(value) && value >= since;

/** Named above, or a moment later than all the records given: when this bench was started, or asked. */
const mayDiffer = (route: string, difference: Difference, since: string) =>
	MAY_DIFFER.some(
		(each) => each.route.test(route) && each.path.test(difference.path),
	) ||
	isListedNoMore(route, difference) ||
	(isMomentSince(difference.was, since) && isMomentSince(difference.is, since));

const isHolder = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

function* differing(
	was: unknown,
	is: unknown,
	path: string,
): Generator<Difference> {
	if (
		!isHolder(was) ||
		!isHolder(is) ||
		Array.isArray(was) !== Array.isArray(is)
	) {
		if (!Object.is(was, is)) yield { path, was, is };
		return;
	}
	for (const key of new Set([...Object.keys(was), ...Object.keys(is)]))
		yield* differing(
			was[key],
			is[key],
			Array.isArray(was) ? `${path}[${key}]` : path ? `${path}.${key}` : key,
		);
}

/** The status and type of an answer, then its JSON, or its text where it is none. */
function partsOf(answer: string): { head: string; body: unknown } {
	const end = answer.indexOf("\n");
	const text = answer.slice(end + 1);
	try {
		return { head: answer.slice(0, end), body: JSON.parse(text) };
	} catch {
		return { head: answer.slice(0, end), body: text };
	}
}

/** What differs between two answers at an address of `route`, but for what may. */
export function differencesOf(
	route: string,
	was: string,
	is: string,
	/** When the first of the two builds was started (ISO). */
	since: string,
): Difference[] {
	if (was === is) return [];
	const [before, after] = [partsOf(was), partsOf(is)];
	return [
		...differing(before.head, after.head, "(status and type)"),
		...differing(before.body, after.body, ""),
	].filter((each) => !mayDiffer(route, each, since));
}
