// A run's custom stream events as the Client's out rows (one-design#D3): kind, summary, consecutive text joined.
import type { CustomEventRecord } from "../records";
import type { ClientOut } from "./client-types";

const SUMMARY_MAX = 120;

type Payload = Record<string, unknown>;

const isPayload = (value: unknown): value is Payload =>
	typeof value === "object" && value !== null && !Array.isArray(value);

export function kindOf(payload: unknown): string {
	return isPayload(payload) && typeof payload.kind === "string"
		? payload.kind
		: "custom";
}

/**
 * `research:<id>|think:<id>` → `think`. The root namespace names no node: the parent graph's node is the root task that
 * ran at the event's step (`rootNodeAt`), and the row stays `—` when none, or several, ran there.
 */
function nodeOf(
	namespace: string,
	step: number,
	rootNodeAt: (step: number) => string | undefined,
): string {
	const last = namespace.split("|").filter(Boolean).at(-1);
	return last?.split(":")[0] || rootNodeAt(step) || "—";
}

const oneLine = (text: string): string => {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > SUMMARY_MAX
		? `${flat.slice(0, SUMMARY_MAX - 1)}…`
		: flat;
};

const shown = (value: unknown): string =>
	typeof value === "string" ? value : JSON.stringify(value);

const nonEmpty = (value: unknown): boolean =>
	value !== undefined && value !== null && value !== "";

/** A step's progress: `{at, of, item}` as `0/37 · item`; any other value as it is. */
function progressOf(progress: unknown): string | undefined {
	if (!nonEmpty(progress)) return undefined;
	if (isPayload(progress) && typeof progress.at === "number") {
		const fraction =
			typeof progress.of === "number"
				? `${progress.at}/${progress.of}`
				: `${progress.at}`;
		return nonEmpty(progress.item)
			? `${fraction} · ${shown(progress.item)}`
			: fraction;
	}
	return shown(progress);
}

const stringField = (from: unknown, ...names: string[]): string | undefined => {
	if (!isPayload(from)) return undefined;
	for (const name of names) {
		const value = from[name];
		if (typeof value === "string" && value !== "") return value;
	}
	return undefined;
};

/** The first nested object that says its own string `kind`. */
const nestedOf = (payload: Payload): Payload | undefined =>
	Object.values(payload).find(
		(value): value is Payload =>
			isPayload(value) && typeof value.kind === "string" && value.kind !== "",
	);

/** What a payload carries, counted: its first list, named as the list is: `1 row`, `5 edits`. */
function carriedOf(from: Payload): string | undefined {
	const list = Object.entries(from).find(([, value]) => Array.isArray(value));
	if (!list) return undefined;
	const [field, items] = list;
	const count = (items as unknown[]).length;
	const plural = field.endsWith("s") ? field : `${field}s`;
	const singular = field.endsWith("s") ? field.slice(0, -1) : field;
	return `${count} ${count === 1 ? singular : plural}`;
}

/** A payload with a nested `kind` says that kind, and what its list carries: `a.kind (2 things)`; else null. */
function meaningOf(payload: Payload): string | null {
	const nested = nestedOf(payload);
	const carried = (nested && carriedOf(nested)) || carriedOf(payload);
	const own = typeof payload.kind === "string" ? payload.kind : undefined;
	const name =
		(nested?.kind as string | undefined) ?? (carried ? own : undefined);
	if (name === undefined && carried === undefined) return null;
	return [name, carried && (name ? `(${carried})` : carried)]
		.filter(Boolean)
		.join(" ");
}

function summaryOf(payload: unknown): string {
	if (isPayload(payload)) {
		if (payload.kind === "text" && typeof payload.text === "string")
			return oneLine(payload.text);
		if (payload.kind === "step") {
			const parts = [
				payload.label,
				progressOf(payload.progress),
				payload.result,
			]
				.filter(nonEmpty)
				.map(shown);
			if (parts.length > 0) return oneLine(parts.join(" · "));
		}
		const meaning = meaningOf(payload);
		if (meaning !== null) return oneLine(meaning);
		return oneLine(Object.keys(payload).slice(0, 4).join(", "));
	}
	return oneLine(shown(payload) ?? "");
}

const textOf = (payload: unknown): string | undefined =>
	isPayload(payload) &&
	payload.kind === "text" &&
	typeof payload.text === "string"
		? payload.text
		: undefined;

const atOf = (arrivedMs: number | undefined): { atSeconds?: number } =>
	arrivedMs === undefined ? {} : { atSeconds: arrivedMs / 1000 };

/** The rows in stream order; each `match` is null and left to the matcher. */
export function outRowsOf(
	events: CustomEventRecord[],
	/** Each event's arrival (epoch ms), same order; undefined where it was replayed. */
	arrivals: (number | undefined)[],
	rootNodeAt: (step: number) => string | undefined,
): ClientOut[] {
	const rows: ClientOut[] = [];
	for (const [index, event] of events.entries()) {
		const text = textOf(event.value);
		const last = rows.at(-1);
		if (
			text !== undefined &&
			last?.kind === "text" &&
			last.fragments !== undefined &&
			last.namespace === event.namespace &&
			last.step === event.step
		) {
			const joined = `${(last.payload as { text: string }).text}${text}`;
			last.payload = { kind: "text", text: joined };
			last.summary = oneLine(joined);
			last.fragments += 1;
			continue;
		}
		if (
			last?.kind === "step" &&
			last.namespace === event.namespace &&
			last.step === event.step &&
			JSON.stringify(last.payload) === JSON.stringify(event.value)
		) {
			last.repeats = (last.repeats ?? 1) + 1;
			continue;
		}
		rows.push({
			n: rows.length + 1,
			node: nodeOf(event.namespace, event.step, rootNodeAt),
			step: event.step,
			namespace: event.namespace,
			...atOf(arrivals[index]),
			kind: kindOf(event.value),
			summary: summaryOf(event.value),
			...(text === undefined ? {} : { fragments: 1 }),
			payload: text === undefined ? event.value : { kind: "text", text },
			match: null,
		});
	}
	return rows;
}
