// What a version is called: its number, in the order they were first sent, and the agent's sentence on what it tried. The
// number is what a human says; pressed, it opens the version, also inside a row that opens something else.
import type { ExperimentComparisons, VersionKey } from "@graph-bench/contracts";
import { createContext, useContext } from "react";
import { nameOf, ORIGINAL } from "./comparisons-reading";

const Opens = createContext<(key: VersionKey) => void>(() => undefined);
export const OpensVersion = Opens.Provider;
export const useOpenVersion = () => useContext(Opens);

/** `original`, or `v12`; one just sent has none until the bench is read again. */
export function numberOf(held: ExperimentComparisons, key: VersionKey): string {
	if (key === ORIGINAL) return "original";
	const n = held.versions.find((version) => version.key === key)?.number;
	return n === undefined ? "v…" : `v${n}`;
}

type Named = { held: ExperimentComparisons; of: VersionKey };
export function VersionNumber({
	held,
	of,
	named,
	asked,
}: Named & {
	/** Its sentence stands in the press too. */
	named?: boolean;
	/** Within a question. */
	asked?: boolean;
}) {
	const open = useContext(Opens);
	return (
		<button
			type="button"
			className="cp-v"
			title={`open ${numberOf(held, of)}`}
			onClick={() => open(of)}
		>
			{numberOf(held, of)}
			{named && of !== ORIGINAL && <span> {nameOf(held, of)}</span>}
			{asked && "?"}
		</button>
	);
}

/** The number, then the sentence; the original's number says it all. */
export const VersionName = (props: Named) => (
	<>
		<VersionNumber {...props} />
		{props.of !== ORIGINAL && <> {nameOf(props.held, props.of)}</>}
	</>
);
