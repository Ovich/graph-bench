import type { SaidOnceNotice } from "@graph-bench/contracts";
import { useState } from "react";
import { LineWithLinks } from "../lib/line-with-links";

/** The notices this browser closed, each by its time and words (T151b): the page's alone, never the CLI's line. */
const CLOSED_KEY = "gbench.gathered-closed";
/** As many closed notices kept: a day's are far fewer. */
const CLOSED_KEPT = 200;

const keyOf = (notice: SaidOnceNotice) => `${notice.at} ${notice.text}`;

/** The notices not closed on this page. */
export const unseenNotices = (
	polled: SaidOnceNotice[],
	closed: string[],
): SaidOnceNotice[] =>
	polled.filter((notice) => !closed.includes(keyOf(notice)));

function closedNotices(): string[] {
	try {
		return JSON.parse(
			globalThis.localStorage?.getItem(CLOSED_KEY) ?? "[]",
		) as string[];
	} catch {
		return [];
	}
}

/** T56, T151b: what the bench did on its own in the last day, one line each (T66); shown until closed here. */
export function GatheredBanner({
	polled,
}: {
	polled: SaidOnceNotice[] | undefined;
}) {
	const [closed, setClosed] = useState(closedNotices);
	const shown = unseenNotices(polled ?? [], closed);
	if (!shown.length) return null;
	const close = () => {
		const next = [...closed, ...shown.map(keyOf)].slice(-CLOSED_KEPT);
		try {
			globalThis.localStorage?.setItem(CLOSED_KEY, JSON.stringify(next));
		} catch {
			// a page that cannot keep it closes it for this visit
		}
		setClosed(next);
	};
	return (
		<div
			className="banner"
			role="status"
			data-testid="gathered-banner"
			data-component="GatheredBanner"
		>
			{/* first, so it floats right of the first line */}
			<button
				type="button"
				className="banner-close"
				aria-label="close"
				data-testid="close-gathered"
				onClick={close}
			>
				×
			</button>
			{shown.map((notice) => (
				<div key={keyOf(notice)}>
					<LineWithLinks line={notice.text} />
				</div>
			))}
		</div>
	);
}
