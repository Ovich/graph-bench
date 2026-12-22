// The bench started again while the page was open (T26): its start time changed between two answers. Said once, by the
// shell's banner, so that what moved on the page has its reason in place.
import { useRef } from "react";

/** The start times seen: the first, and the newest when it is another. */
export interface StartsSeen {
	first?: string;
	again?: string;
}

/** The starts seen once the bench answers with `startedAt`. */
export function startsSeenAfter(
	seen: StartsSeen,
	startedAt: string | undefined,
): StartsSeen {
	if (startedAt === undefined) return seen;
	const first = seen.first ?? startedAt;
	return startedAt === first ? { ...seen, first } : { first, again: startedAt };
}

/** When the bench last started again under this page's eyes; undefined until it does. */
export function useRestartSeen(
	startedAt: string | undefined,
): string | undefined {
	const seen = useRef<StartsSeen>({});
	seen.current = startsSeenAfter(seen.current, startedAt);
	return seen.current.again;
}
