import { callNumberOf, type LabSource } from "@graph-bench/contracts";

/** The lab's call as v17 names it: `<graph> · <node> <call> ↗`; a lab with no call says what it came from. */
export function CallOfLab(props: {
	source: LabSource;
	onOpenCall: (address: string) => void;
	className: string;
}) {
	const { source } = props;
	switch (source.from) {
		case "call":
			return (
				<button
					type="button"
					className={props.className}
					title="open this call in its graph's Calls"
					data-testid="lab-call"
					data-component="lab-round-call"
					onClick={() => props.onOpenCall(source.address)}
				>
					<span className="lcp">
						{source.graphId} · {source.node}
					</span>{" "}
					<span className="lcid">{callNumberOf(source.n)}</span>{" "}
					<span className="lcgo">↗</span>
				</button>
			);
		case "variant":
			return (
				<span
					className={props.className}
					data-testid="lab-call"
					data-component="lab-round-call"
				>
					opened from v:{source.variant}
				</span>
			);
		case "new":
			return (
				<span
					className={props.className}
					data-testid="lab-call"
					data-component="lab-round-call"
				>
					written by hand
				</span>
			);
		case "request":
			return (
				<span
					className={props.className}
					data-testid="lab-call"
					data-component="lab-round-call"
				>
					imported request {source.file}
				</span>
			);
	}
}
