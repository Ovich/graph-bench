// Business-case labels (sequential-testing #D17, §4.1 item 6), the same words on the CLI and the page. A case: the tags
// program's description, else the one kept (`case_descriptions`), else `<domain tag> · turn N · "<its input>…"`. A
// conversation: its first case's description, else `<domain tag> · N turns`, else its key. The domain tag is the
// experiment's balance key's value; turn N the case's 1-based place in its thread. Nothing is asked here: a label is
// read from what is kept, so a case is never described twice.
import {
	type ComparisonDetail,
	caseLabelFallbackOf,
	conversationLabelOf,
} from "@graph-bench/contracts";
import type {
	CaseRecord,
	EntryRecord,
	ExperimentRecord,
	Records,
} from "../records";
import { tagValueOf } from "./proposed-mix";
import { threadsOf } from "./threads";

type ConversationHead = NonNullable<
	ComparisonDetail["conversationHeads"]
>[number];

interface CaseLabelling {
	/** A case's label, by name; none for a case not given. */
	labelOf: (name: string) => string | undefined;
	/** What a case was asked, its input's first text whole; none for a case not given or whose input holds no text. */
	askedOf: (name: string) => string | undefined;
	/** Each conversation of the cases, its cases in turn order, in the order its first case was recorded. */
	conversationHeads: ConversationHead[];
}

/** Keys of string leaves that name, not say: skipped when finding what a case was asked. */
const NAMING_KEYS = new Set(["role", "type", "id", "name"]);

/** The first text an input holds, depth first, its naming keys skipped: what a message-shaped input asks. */
function askedTextOf(input: unknown): string {
	if (typeof input === "string") return input;
	const values = Array.isArray(input)
		? input
		: input && typeof input === "object"
			? Object.entries(input).flatMap(([key, value]) =>
					NAMING_KEYS.has(key) ? [] : [value],
				)
			: [];
	for (const value of values) {
		const found = askedTextOf(value);
		if (found) return found;
	}
	return "";
}

/** The entry a case was made from: a whole graph's its own, a step's its run's root entry; none from before the store capture. */
function entryOfCase(
	records: Records,
	found: CaseRecord,
): EntryRecord | undefined {
	const own = records.entries.get(found.taskId);
	if (own) return own;
	const run = records.runs.get({ graphId: found.graph, name: found.sourceRun });
	return run ? records.entries.ofRun(run.runId) : undefined;
}

/** The labels of these cases and the heads of their conversations; `balance` the key whose value is a case's domain tag. */
export function caseLabellingOf(
	records: Records,
	cases: readonly CaseRecord[],
	{ balance }: { balance?: string },
): CaseLabelling {
	const conversationOf = threadsOf(cases);
	const byConversation = Map.groupBy(
		[...cases].sort((one, other) =>
			one.startedAt.localeCompare(other.startedAt),
		),
		({ name }) => conversationOf.get(name) ?? name,
	);
	const described = new Map(
		cases.map((found) => {
			const entry = entryOfCase(records, found);
			const tag = balance && entry?.tags ? tagValueOf(entry.tags, balance) : "";
			const description =
				entry?.description ??
				records.caseDescriptions.get("case", entry?.entry ?? found.name);
			return [found.name, { ...(tag ? { tag } : {}), description }];
		}),
	);
	const labels = new Map<string, string>();
	const conversationHeads = [...byConversation].map(([key, held]) => {
		for (const [at, found] of held.entries()) {
			const { tag, description } = described.get(found.name) ?? {};
			labels.set(
				found.name,
				description ??
					caseLabelFallbackOf({
						...(tag ? { tag } : {}),
						turn: at + 1,
						input: askedTextOf(found.input),
					}),
			);
		}
		const [first] = held;
		const { tag, description } = described.get(first?.name ?? "") ?? {};
		return {
			key,
			label: conversationLabelOf({
				key,
				...(description ? { description } : {}),
				...(tag ? { tag } : {}),
				turns: held.length,
			}),
			turns: held.length,
			recordedAt: first?.startedAt ?? "",
			cases: held.map(({ name }) => name),
		};
	});
	const asked = new Map(
		cases.map((found) => [found.name, askedTextOf(found.input)]),
	);
	return {
		labelOf: (name) => labels.get(name),
		askedOf: (name) => asked.get(name) || undefined,
		conversationHeads,
	};
}

/** An experiment's labelling: every case it holds, worked on and held back, by its file's balance key. */
export function experimentLabellingOf(
	records: Records,
	{ setup }: ExperimentRecord,
): CaseLabelling {
	return caseLabellingOf(
		records,
		[...setup.cases.tuning, ...(setup.cases.test ?? [])].flatMap(
			(name) => records.cases.get(name) ?? [],
		),
		{ balance: setup.file.read.cases.balance },
	);
}
