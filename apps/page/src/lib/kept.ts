// What was opened on a page, kept while another page is shown: coming back (a tab, the browser's Back, a link's return)
// finds it as it was left. A link to a thing on another page leaves it here before that page opens. Gone with the page.
import { useState } from "react";

const held = new Map<string, unknown>();

export const keep = (key: string, value: unknown): void => {
	held.set(key, value);
};

/** What is kept under `key` now. */
export const keptAt = <T>(key: string): T | undefined =>
	held.get(key) as T | undefined;

/** A state kept under `key`; the component is keyed by it too, so another run starts with its own. */
export function useKept<T>(
	key: string,
	initial: () => T,
): [T, (value: T) => void] {
	const [value, setValue] = useState<T>(() =>
		held.has(key) ? (held.get(key) as T) : initial(),
	);
	return [
		value,
		(next) => {
			held.set(key, next);
			setValue(next);
		},
	];
}

/** Apart from what a view's address says is opened, `graph:…`: another thing, of another form. */
export const graphKeyOf = (graphId: string, run: string) =>
	`drawn:${graphId}/${run}`;

/** What State has open: the step whose state is shown, and a channel; `null`, closed by the person. */
export interface StateOpened {
	step?: number;
	channel?: string | null;
}

/** As it is kept and in the address: `turn@107`, `turn`, `@107`. */
export const stateOpenedText = ({ step, channel }: StateOpened): string =>
	`${channel ?? ""}${step === undefined ? "" : `@${step}`}`;

export function stateOpenedOf(text: string): StateOpened {
	const step = /@(-?\d+)$/.exec(text);
	return {
		channel: (step ? text.slice(0, step.index) : text) || null,
		...(step && { step: Number(step[1]) }),
	};
}

/** What Graph has open: a node as the drawing names it, and one of its tasks. */
export interface GraphOpened {
	node?: string;
	task?: string;
	/** The model call it was opened for: another one opened elsewhere opens its own node. */
	call?: string;
}
