// The one loader of the page (loading-states, animation only): a pane being read keeps its place, and after 150 ms shows
// the graph mark centred with what it reads; after 10 s one line says it is taking long. Cells and menus never use it.
import { useEffect, useState } from "react";
import { LoadingMark } from "./loading-mark";
import "./loading.css";

/** Before this, a read is fast: nothing shows, so nothing flickers. */
const SHOWN_MS = 150;
/** From this, the wait is long enough to say so. */
const LONG_MS = 10_000;

export type LoadingStage = "wait" | "shown" | "long";

export function loadingAtAfter(elapsedMs: number): LoadingStage {
	if (elapsedMs < SHOWN_MS) return "wait";
	return elapsedMs < LONG_MS ? "shown" : "long";
}

/** The stage, counted from the read's start: the loader's mount. */
function useLoadingStage(): LoadingStage {
	const [stage, setStage] = useState<LoadingStage>("wait");
	useEffect(() => {
		const shown = setTimeout(() => setStage("shown"), SHOWN_MS);
		const long = setTimeout(() => setStage("long"), LONG_MS);
		return () => {
			clearTimeout(shown);
			clearTimeout(long);
		};
	}, []);
	return stage;
}

interface LoadingProps {
	/** What is read, in the one verb: "reading the run…". */
	what: string;
	/** Keeps the place's own test id. */
	testId?: string;
	/** false where nothing is read from the bench (a layout drawn in the page): no long-wait line. */
	long?: false;
}

/** The loader at a given stage: what `Loading` draws, and its tests. */
export function LoadingAt(props: LoadingProps & { at: LoadingStage }) {
	const isShown = props.at !== "wait";
	return (
		<div
			data-component="Loading"
			data-at={props.at}
			data-testid={props.testId}
			aria-busy="true"
		>
			<LoadingMark />
			<p data-part="what" role="status" aria-live="polite">
				{isShown && props.what}
				{props.at === "long" && props.long !== false && (
					<span data-part="long">
						this is taking long: <code>gbench</code> shows why
					</span>
				)}
			</p>
		</div>
	);
}

/** A pane's read pending: the loader in the part being read, never over what is already known. */
export function Loading(props: LoadingProps) {
	const at = useLoadingStage();
	return <LoadingAt {...props} at={at} />;
}
