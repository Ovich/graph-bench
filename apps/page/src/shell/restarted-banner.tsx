import { localTimeOf } from "../lib/local-time";

/** The bench started again under the page (T26); onto a new build, the page open is the old one, never "read anew" (T41). */
export function RestartedBanner({
	at,
	newBuild,
}: {
	at: string;
	newBuild: boolean;
}) {
	return (
		<div
			className="banner"
			role="status"
			data-testid="restarted-banner"
			data-component="RestartedBanner"
		>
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
		</div>
	);
}
