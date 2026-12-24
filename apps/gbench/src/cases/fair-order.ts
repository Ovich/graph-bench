// The one order an experiment takes its recorded cases in (runs-cases-waves#D6): what a verdict counts is the
// conversation, so one case of each, at one of its places; the conversations and the place by a hash of their names, which
// nobody chose and which more of them coming in never turns round.
import { createHash } from "node:crypto";
import type { CaseRecord, Records } from "../records";
import { conversationOf, threadsOf } from "./threads";

/** A case that can be replayed, before any of it is pinned: enough to choose it by. */
export interface ListedCase {
	/** The name its record has, or will have once pinned. */
	name: string;
	/** The run it was recorded in. */
	run: string;
	/** What a verdict counts it as. */
	conversation: string;
	/** The thread it was recorded on; none where its run had none. */
	thread?: string;
	/** Its conversation's name where the project's case tags group it, a person or a source (T14). */
	group?: string;
	startedAt: string;
	/** What the cases recorded of one input on one seed share; a step's has none. */
	sameAs?: string;
}

/** The value a case's tags give a key, `""` for none. */
export const tagValueOf = (tags: readonly string[], key: string): string =>
	tags.find((tag) => tag.startsWith(`${key}:`))?.slice(key.length + 1) ?? "";

/** What an identical input on an identical seed shares: the pool counts them once, as the newest (T89). */
export const sameOf = ({
	inputHash,
	snapshotHash,
}: {
	inputHash: string;
	snapshotHash: string;
}): string => `${inputHash}\n${snapshotHash}`;

const mixed = (name: string) => createHash("sha256").update(name).digest("hex");
const byMixed = (one: string, other: string) =>
	mixed(one) < mixed(other) ? -1 : 1;

/** What a line's draw starts from, each a list of cases by name. */
export interface DrawnBefore {
	/** Taken first, whatever their conversation. */
	first: readonly string[];
	/** Taken after those, one a conversation. */
	drawn?: readonly string[];
	/** Their conversations are drawn no more. */
	never?: readonly string[];
}

/**
 * The cases a count takes, by name: those drawn before, as they were taken, so that every version meets the same ones,
 * then one place of each conversation not met yet.
 */
export function drawOrder(
	records: Records,
	listed: readonly ListedCase[],
	{ first, drawn = [], never = [] }: DrawnBefore,
): string[] {
	const conversationsOf = conversationsByName(records, listed);
	const met = new Set([...first, ...never].flatMap(conversationsOf));
	const again = drawn.filter((name) => {
		const its = conversationsOf(name);
		if (its.some((each) => met.has(each))) return false;
		for (const each of its) met.add(each);
		return true;
	});
	const others = [
		...Map.groupBy(
			listed.filter(({ conversation }) => !met.has(conversation)),
			({ conversation }) => conversation,
		),
	]
		.sort(([one], [other]) => byMixed(one, other))
		.map(([, places]) => places.map(({ name }) => name).sort(byMixed)[0] ?? "");
	return [...first, ...again, ...others];
}

/**
 * Every conversation there is, with the cases of it drawn already, by name: those that can be replayed, and those of the
 * cases drawn that nothing lists any more. The one count of an experiment's conversations.
 */
export function conversationsThere(
	records: Records,
	listed: readonly ListedCase[],
	drawn: readonly string[],
): Map<string, string[]> {
	const there = new Map(
		listed.map(({ conversation }) => [conversation, [] as string[]]),
	);
	const conversationsOf = conversationsByName(records, listed);
	const countedAs = threadsOf(
		drawn.flatMap((name) => records.cases.get(name) ?? []),
	);
	for (const names of Map.groupBy(countedAs.keys(), (name) =>
		countedAs.get(name),
	).values()) {
		const its = names.flatMap(conversationsOf);
		const id = its.find((each) => there.has(each)) ?? its[0] ?? "";
		there.set(id, [...(there.get(id) ?? []), ...names]);
	}
	return there;
}

/** A case's conversation, and the one its input was recorded on again since (T89: the same case on another thread). */
function conversationsByName(
	records: Records,
	listed: readonly ListedCase[],
): (name: string) => string[] {
	const byName = new Map(listed.map((each) => [each.name, each.conversation]));
	const byThread = new Map(
		listed.flatMap(({ thread, conversation }) =>
			thread ? [[thread, conversation]] : [],
		),
	);
	const bySame = new Map(
		listed.flatMap(({ sameAs, conversation }) =>
			sameAs ? [[sameAs, conversation]] : [],
		),
	);
	const againOf = ({ taskId, seed }: CaseRecord) => {
		const entry = seed && records.entries.get(taskId);
		return entry && bySame.get(sameOf(records.entries.hashesOf(entry)));
	};
	return (name) => {
		const there = byName.get(name);
		if (there) return [there];
		const held = records.cases.get(name);
		return held
			? [
					byThread.get(held.thread ?? "") ?? conversationOf(held),
					againOf(held) ?? [],
				].flat()
			: [];
	};
}
