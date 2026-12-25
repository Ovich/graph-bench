// Each call of the run in the order sent, as high as it cost: which call stands out, and whether calls grew dearer.
import type { CallRow } from "@graph-bench/contracts";
import { dollarsOf } from "../lib/amount-words";
import { useWidth } from "../lib/clock";
import { KINDS, partsWords } from "./kind-bar";

const HEIGHT = 64;
const TOP = 14;

/** The longest stretch of calls too cheap to be seen at this scale: said in words, or it reads as missing. */
function longestLowStretch(calls: CallRow[], under: number) {
	let best: { from: number; count: number; most: number } | undefined;
	let from = 0;
	let most = 0;
	for (let at = 0; at <= calls.length; at++) {
		const cost = calls[at]?.cost ?? 0;
		if (at < calls.length && cost < under) {
			most = Math.max(most, cost);
			continue;
		}
		if (at - from > (best?.count ?? 0)) best = { from, count: at - from, most };
		from = at + 1;
		most = 0;
	}
	return best;
}

export function CostStrip(props: {
	calls: CallRow[];
	picked?: string | null;
	onPick: (number: string) => void;
}) {
	const { ref, width } = useWidth<HTMLDivElement>();
	const { calls } = props;
	const highest = Math.max(...calls.map((call) => call.cost ?? 0)) || 1;
	const step = Math.min(14, width / calls.length);
	const wide = Math.max(1, step - (step > 3 ? 1 : 0.4));
	const low = longestLowStretch(calls, (highest / HEIGHT) * 1.5);
	const lowWide = low ? low.count * step : 0;
	const dearest = calls.findIndex((call) => call.cost === highest);
	return (
		<div className="coststrip" ref={ref} data-component="cost-strip">
			{width > 0 && (
				<svg
					width={width}
					height={HEIGHT + TOP + 2}
					role="img"
					aria-label={`what each of ${calls.length} calls cost, in the order sent`}
				>
					{/* the one line inside: the dearest call's height, named at its left */}
					<line x1={0} x2={width} y1={TOP} y2={TOP} className="grid" />
					<text x={0} y={TOP - 4}>
						{dollarsOf(highest)}, call {calls[dearest]?.number}
					</text>
					<text x={width} y={TOP - 4} textAnchor="end">
						{calls.length} calls, in the order sent
					</text>
					{calls.map((call, index) => {
						const x = index * step;
						const cost = call.cost ?? 0;
						const high = (cost / highest) * HEIGHT;
						let y = TOP + HEIGHT;
						const on = call.number === props.picked;
						return (
							<g
								key={call.seq}
								className={on ? "item on" : "item"}
								onPointerDown={() => call.number && props.onPick(call.number)}
							>
								<title>
									{[
										call.number,
										call.path.join(" › "),
										call.cost == null ? "no price" : dollarsOf(call.cost),
										call.dollars && cost
											? partsWords(call.dollars, cost)
											: undefined,
									]
										.filter(Boolean)
										.join(" · ")}
								</title>
								<rect
									className="hit"
									x={x}
									y={TOP}
									width={step}
									height={HEIGHT}
								/>
								{call.dollars
									? KINDS.map(({ kind, fill }) => {
											const part =
												((call.dollars?.[kind] ?? 0) / highest) * HEIGHT;
											y -= part;
											return (
												<rect
													key={kind}
													x={x}
													y={y}
													width={wide}
													height={part}
													fill={fill}
													{...(kind === "plain" && {
														stroke: "var(--plain-edge)",
														strokeWidth: 0.6,
													})}
												/>
											);
										})
									: high > 0 && (
											<rect
												x={x}
												y={y - high}
												width={wide}
												height={high}
												fill="var(--mark)"
											/>
										)}
								{on && (
									<rect
										className="ring"
										x={x - 1.5}
										y={TOP + HEIGHT - Math.max(4, high) - 1.5}
										width={wide + 3}
										height={Math.max(4, high) + 3}
									/>
								)}
							</g>
						);
					})}
					{low && lowWide > 190 && (
						<text
							x={(low.from + low.count / 2) * step}
							y={TOP + HEIGHT - 12}
							textAnchor="middle"
						>
							{low.count} calls, none over {dollarsOf(low.most)}
						</text>
					)}
					<line
						x1={0}
						x2={width}
						y1={TOP + HEIGHT}
						y2={TOP + HEIGHT}
						className="base"
					/>
				</svg>
			)}
		</div>
	);
}
