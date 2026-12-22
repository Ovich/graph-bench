// The bench started again while the page was open (T26): its start time changed between two answers. Said once, by the
// shell's banner, so that what moved on the page has its reason in place. Started onto another build (T41), the page open
// is the old build's: it says so and offers the reload, never that it was read anew.
import { useRef } from "react";

/** The start times seen: the first, and the newest when it is another; the build first seen, and whether it changed. */
interface StartsSeen {
	first?: string;
	again?: string;
	firstBuild?: string;
	newBuild?: boolean;
}

/** The starts seen once the bench answers with `startedAt`, of the build `build` (its version and dev sha). */
export function startsSeenAfter(
	seen: StartsSeen,
	startedAt: string | undefined,
	build?: string,
): StartsSeen {
	if (startedAt === undefined) return seen;
	const first = seen.first ?? startedAt;
	const firstBuild = seen.firstBuild ?? build;
	const newBuild =
		seen.newBuild || (build !== undefined && build !== firstBuild);
	return {
		first,
		firstBuild,
		newBuild,
		...(startedAt === first
			? seen.again
				? { again: seen.again }
				: {}
			: { again: startedAt }),
	};
}

/** When the bench last started again under this page's eyes, and whether onto another build; none until it does. */
export function useRestartSeen(
	startedAt: string | undefined,
	build: string | undefined,
): { at?: string; newBuild: boolean } {
	const seen = useRef<StartsSeen>({});
	seen.current = startsSeenAfter(seen.current, startedAt, build);
	return {
		...(seen.current.again ? { at: seen.current.again } : {}),
		newBuild: seen.current.newBuild ?? false,
	};
}
