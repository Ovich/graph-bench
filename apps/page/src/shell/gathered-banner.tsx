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
				<div key={line}>
					<LinedWords line={line} />
				</div>
			))}
		</div>
	);
}

/** A web address in a line, e.g. the index's `open http://localhost:…/open/<hash>`. */
const WEB_ADDRESS = /(https?:\/\/\S+)/;

/** A line said once, its web addresses links, keyboard-reachable (V2-29): never copied by hand. */
function LinedWords({ line }: { line: string }) {
	return line.split(WEB_ADDRESS).map((part, at) =>
		at % 2 === 1 ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line, in their order
			<a key={at} href={part}>
				{part}
			</a>
		) : (
			part
		),
	);
}
