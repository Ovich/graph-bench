import { useEffect, useState } from "react";
import { localTimeOf } from "../lib/local-time";

/** How long the banner of a restart on the same build stays: it asks nothing of the person (T51). */
export const RESTART_SAID_MS = 60_000;

/** The bench started again under the page (T26); onto a new build, the page open is the old one, never "read anew" (T41). */
export function RestartedBanner({
	at,
	newBuild,
}: {
	at: string;
	newBuild: boolean;
}) {
	const [closedAt, setClosedAt] = useState<string>();
	// T51: said, then gone on its own; the new build's reload stays until it is closed
	useEffect(() => {
		if (newBuild) return;
		const timer = setTimeout(() => setClosedAt(at), RESTART_SAID_MS);
		return () => clearTimeout(timer);
	}, [at, newBuild]);
	if (closedAt === at) return null;
	return (
		<div
			className="banner"
			role="status"
			data-testid="restarted-banner"
			data-component="RestartedBanner"
		>
			<span>
				<b>The bench started again</b> at {localTimeOf(at, "minutes")}
				{newBuild ? (
					<>
						{" "}
						on a new build: this page is the old one.{" "}
						<button
							type="button"
							data-testid="reload-new-build"
							onClick={() => window.location.reload()}
						>
							reload
						</button>
					</>
				) : (
					": what was open was read anew."
				)}
			</span>
			<button
				type="button"
				className="banner-close"
				aria-label="close"
				data-testid="close-restarted"
				onClick={() => setClosedAt(at)}
			>
				×
			</button>
		</div>
	);
}
