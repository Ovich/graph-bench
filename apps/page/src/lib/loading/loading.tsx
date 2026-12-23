// The one loader of the page (loading-states, animation only): a pane being read keeps its place, and after 150 ms shows
// the graph mark centred with what it reads; after 10 s one line says it is taking long. Cells and menus never use it.
import { useEffect, useState } from "react";
import { LoadingMark } from "./loading-mark";
import "./loading.css";

/** Before this, a read is fast: nothing shows, so nothing flickers. */
const SHOWN_MS = 150;
/** From this, the wait is long enough to say so. */
const LONG_MS = 10_000;

type LoadingStage = "wait" | "shown" | "long";

export function loadingAtAfter(elapsedMs: number): LoadingStage {
	if (elapsedMs < SHOWN_MS) return "wait";
	return elapsedMs < LONG_MS ? "shown" : "long";
}

/** The clock a read's stages are counted by: the page's own, or a test's. */
interface LoadingClock {
	now: () => number;
	/** Calls `fire` after `ms`; what it returns cancels it. */
	after: (ms: number, fire: () => void) => () => void;
}

const pageClock: LoadingClock = {
	now: () => Date.now(),
	after: (ms, fire) => {
		const timer = setTimeout(fire, ms);
		return () => clearTimeout(timer);
	},
};

/**
 * Tells each stage a read reaches, counted from now, as `loadingAtAfter` times it: checked at the moments it can change.
 * What it returns stops it.
 */
export function followLoadingStages(
	onStage: (stage: LoadingStage) => void,
	clock: LoadingClock = pageClock,
): () => void {
	const startedAt = clock.now();
	const cancels = [SHOWN_MS, LONG_MS].map((ms) =>
		clock.after(ms, () => onStage(loadingAtAfter(clock.now() - startedAt))),
	);
	return () => {
		for (const cancel of cancels) cancel();
	};
}

/** The stage, counted from the read's start: the loader's mount. */
function useLoadingStage(): LoadingStage {
	const [stage, setStage] = useState<LoadingStage>("wait");
	useEffect(() => followLoadingStages(setStage), []);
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
