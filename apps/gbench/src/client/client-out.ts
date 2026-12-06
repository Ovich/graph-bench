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

/** `research:<id>|think:<id>` → `think`; the root namespace has no node. */
function nodeOf(namespace: string): string {
	const last = namespace.split("|").filter(Boolean).at(-1);
	return last?.split(":")[0] || "—";
}

const oneLine = (text: string): string => {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > SUMMARY_MAX
		? `${flat.slice(0, SUMMARY_MAX - 1)}…`
		: flat;
};

const shown = (value: unknown): string =>
	typeof value === "string" ? value : JSON.stringify(value);

function summaryOf(payload: unknown): string {
	if (isPayload(payload)) {
		if (payload.kind === "text" && typeof payload.text === "string")
			return oneLine(payload.text);
		if (payload.kind === "step") {
			const parts = [payload.label, payload.progress, payload.result]
				.filter((part) => part !== undefined && part !== null && part !== "")
				.map(shown);
			if (parts.length > 0) return oneLine(parts.join(" · "));
		}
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

const atOf = (arrivedMs: number | undefined): { at?: string } =>
	arrivedMs === undefined ? {} : { at: new Date(arrivedMs).toISOString() };

/** The rows in stream order; each `match` is null and left to the matcher. */
export function outRowsOf(
	events: CustomEventRecord[],
	/** Each event's arrival (epoch ms), same order; undefined where it was replayed. */
	arrivals: (number | undefined)[],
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
		rows.push({
			n: rows.length + 1,
			node: nodeOf(event.namespace),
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
