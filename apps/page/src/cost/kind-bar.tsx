// A cost as a bar in dollars, in its four parts, always in this order: what the cache gave, what was written to it, what
// it did not cover, the reply. One scale down the page: a bar twice as long cost twice as much.
import type { DollarsByKind } from "@graph-bench/contracts";
import { dollarsOf, percentOf } from "../lib/amount-words";

export const KINDS: {
	kind: keyof DollarsByKind;
	fill: string;
	words: string;
}[] = [
	{ kind: "read", fill: "var(--read)", words: "cache read" },
	{ kind: "written", fill: "var(--written)", words: "cache written" },
	{ kind: "plain", fill: "var(--plain)", words: "input, not cached" },
	{ kind: "output", fill: "var(--out)", words: "output" },
];

/** The parts in words, for a tooltip. */
export const partsWords = (dollars: DollarsByKind, total: number): string =>
	KINDS.filter(({ kind }) => dollars[kind] > 0)
		.map(
			({ kind, words }) =>
				`${words} ${dollarsOf(dollars[kind])} (${percentOf(dollars[kind] / total)})`,
		)
		.join(" · ");

export function KindBar(props: {
	cost: number | null;
	/** Without its parts the bar is whole, in one quiet fill: never split by tokens under a length in dollars. */
	dollars?: DollarsByKind;
	/** What the full width is, in dollars. */
	scale: number;
}) {
	const { cost, dollars } = props;
	if (!cost) return <span className="kindbar" />;
	return (
		<span
			className="kindbar"
			title={dollars ? partsWords(dollars, cost) : undefined}
		>
			<span style={{ width: `${(cost / props.scale) * 100}%` }}>
				{dollars ? (
					KINDS.filter(({ kind }) => dollars[kind] > 0).map(
						({ kind, fill }) => (
							<b
								key={kind}
								className={kind === "plain" ? "edge" : undefined}
								style={{ flexGrow: dollars[kind] / cost, background: fill }}
							/>
						),
					)
				) : (
					<b style={{ flexGrow: 1, background: "var(--mark)" }} />
				)}
			</span>
		</span>
	);
}
