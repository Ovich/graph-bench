// An experiment left open goes to its new version as it starts (runs-cases-waves#D40): once per version, and never while
// something is read, whose version is offered on the top line until it is gone to.
import type { OverviewExperiment } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { isBeforeFirstVersion } from "./before-first-version";

/** The versions this page saw there, and the one that started while something was read. */
interface VersionsSeen {
	names: ReadonlySet<string>;
	offered?: string;
}

export const versionsThere = ({
	versions,
}: OverviewExperiment): VersionsSeen => ({
	names: new Set(versions.map(({ name }) => name)),
});

/** What the experiment as it is now changes for a page that saw it before: the version to open, or to offer. */
export function startedSince(
	experiment: OverviewExperiment,
	seen: VersionsSeen,
	{ shown, isReading }: { shown: string | undefined; isReading: boolean },
): { seen: VersionsSeen; opens?: string } {
	const started = experiment.versions.findLast(
		({ name, original }) => !original && !seen.names.has(name),
	)?.name;
	if (started) {
		const names = new Set([...seen.names, ...versionsThere(experiment).names]);
		return isReading
			? { seen: { names, offered: started } }
			: { seen: { names }, opens: started };
	}
	const { names, offered } = seen;
	const isOver =
		offered === shown ||
		!experiment.versions.some(({ name }) => name === offered);
	return { seen: offered && isOver ? { names } : seen };
}

/** Whether the page goes over to the experiment that opened after this one: once, from one it saw running that ended with
 * nothing asked of any case; never from one with something to look at, nor while something is read. */
export const goesOver = (
	experiment: OverviewExperiment,
	{ wasRunning, isReading }: { wasRunning: boolean; isReading: boolean },
): boolean =>
	wasRunning &&
	!isReading &&
	experiment.phase !== "running" &&
	!experiment.cases &&
	isBeforeFirstVersion(experiment);

/** Goes over to the next experiment as it opens, where nothing was tried in this one. */
export function useNextOpened(
	experiment: OverviewExperiment,
	next: number | undefined,
	isReading: () => boolean,
	open: () => void,
): void {
	const wasRunning = useRef(false);
	if (experiment.phase === "running") wasRunning.current = true;
	const latest = useRef({ isReading, open });
	latest.current = { isReading, open };
	useEffect(() => {
		if (next === undefined || experiment.phase === "running") return;
		const goes = goesOver(experiment, {
			wasRunning: wasRunning.current,
			isReading: latest.current.isReading(),
		});
		wasRunning.current = false;
		if (goes) latest.current.open();
	}, [experiment, next]);
}

/** Opens a version of the experiment as it starts; what it gives is the one offered instead. */
export function useVersionStarted(
	experiment: OverviewExperiment,
	shown: string | undefined,
	isReading: () => boolean,
	open: (name: string) => void,
): string | undefined {
	const [seen, setSeen] = useState(() => versionsThere(experiment));
	const latest = useRef({ isReading, open });
	latest.current = { isReading, open };
	useEffect(() => {
		const now = startedSince(experiment, seen, {
			shown,
			isReading: latest.current.isReading(),
		});
		if (now.seen === seen) return;
		setSeen(now.seen);
		if (now.opens) latest.current.open(now.opens);
	}, [experiment, seen, shown]);
	return seen.offered;
}
