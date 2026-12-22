import { useState } from "react";

/** T56: what a start did on its own, in the one poll that carried it, one line each (T66); kept until closed. */
export function GatheredBanner({ polled }: { polled: string | undefined }) {
	const [said, setSaid] = useState(polled);
	const [closed, setClosed] = useState<string>();
	if (polled && polled !== said) setSaid(polled);
	if (!said || said === closed) return null;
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
				onClick={() => setClosed(said)}
			>
				×
			</button>
			{said.split("\n").map((line) => (
				<div key={line}>{line}</div>
			))}
		</div>
	);
}
