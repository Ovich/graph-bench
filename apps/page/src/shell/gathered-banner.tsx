import { useState } from "react";

/** T56: the checkouts a start gathered into the project, in the one poll that carried it; kept until closed. */
export function GatheredBanner({ polled }: { polled: string | undefined }) {
	const [line, setLine] = useState(polled);
	const [closed, setClosed] = useState<string>();
	if (polled && polled !== line) setLine(polled);
	if (!line || line === closed) return null;
	return (
		<div
			className="banner"
			role="status"
			data-testid="gathered-banner"
			data-component="GatheredBanner"
		>
			<span>{line}</span>
			<button
				type="button"
				className="banner-close"
				aria-label="close"
				data-testid="close-gathered"
				onClick={() => setClosed(line)}
			>
				×
			</button>
		</div>
	);
}
