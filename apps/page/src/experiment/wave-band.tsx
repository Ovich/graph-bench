// A version's waves in its list of cases (each line that asked for more cases or more replays is one): the pairs each
// brought, under its band. A case asked for more replays later stands under both, each with its own pairs.
import type { PairRow, WaveCase } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import "./wave-band.css";

type CaseRows = readonly [name: string, rows: readonly PairRow[]];

export interface Wave {
	/** From 1; none for all its cases, when they came in one wave. */
	n?: number;
	byCase: CaseRows[];
}

/** The cases as listed, wave by wave; whole when there are no several waves, or none brought these. */
export function inWaves(
	byCase: readonly CaseRows[],
	pairs: readonly PairRow[],
	waves: readonly (readonly WaveCase[])[] | undefined,
): Wave[] {
	const whole = [{ byCase: [...byCase] }];
	if (!waves || waves.length < 2) return whole;
	const place = new Map<string, number>();
	for (const rows of Map.groupBy(pairs, (each) => each.case).values())
		rows.forEach(({ id }, at) => {
			place.set(id, at);
		});
	const waveOf = (row: PairRow) =>
		waves.findIndex((added) =>
			added.some(
				(each) => each.case === row.case && (place.get(row.id) ?? 0) < each.to,
			),
		) + 1;
	const wave = new Map(
		byCase.flatMap(([, rows]) => rows.map((row) => [row.id, waveOf(row)])),
	);
	const ns = [...new Set(wave.values())].sort((one, other) => one - other);
	if (!ns.some(Boolean)) return whole;
	return ns.map((n) => ({
		...(n ? { n } : {}),
		byCase: byCase.flatMap(([name, rows]): CaseRows[] => {
			const its = rows.filter(({ id }) => wave.get(id) === n);
			return its.length ? [[name, its]] : [];
		}),
	}));
}

/** The pairs in the order they are listed: the one the keys step through. */
export const listedIn = (waves: readonly Wave[]): PairRow[] =>
	waves.flatMap(({ byCase }) => byCase.flatMap(([, rows]) => rows));

export function WaveBand({ n, byCase }: { n: number; byCase: CaseRows[] }) {
	const pairs = byCase.reduce((sum, [, rows]) => sum + rows.length, 0);
	return (
		<h4
			className="wave-band"
			data-component="WaveBand"
			data-wave={n}
			tabIndex={-1}
			title={`${countOf(byCase.length, "case")}, ${countOf(pairs, "pair")}`}
		>
			Wave {n}
		</h4>
	);
}

/** The band of a wave brought up and given the keyboard, from its segment above. */
export function showWave(cases: HTMLElement | null, n: number) {
	const band = cases?.querySelector<HTMLElement>(`[data-wave="${n}"]`);
	band?.scrollIntoView({ block: "start", behavior: "smooth" });
	band?.focus({ preventScroll: true });
}

/** One segment a wave in a stage's bar, filled by how much of it is in; pressed, its cases. Its count is in the
 * stage's own tip. */
export const WaveSegments = (props: {
	waves: readonly { done: number; of: number }[];
	unit: string;
	onWave?: (n: number) => void;
}) => (
	<span className="wave-segments" data-component="WaveSegments">
		{props.waves.map(({ done, of }, at) => {
			const told = `Wave ${at + 1} · ${done} of ${countOf(of, props.unit)}`;
			return (
				<button
					// biome-ignore lint/suspicious/noArrayIndexKey: a wave is its place, never moved
					key={at}
					type="button"
					className={done >= of ? "done" : done ? "now" : undefined}
					style={
						{
							"--share": `${of ? (100 * done) / of : 0}%`,
						} as React.CSSProperties
					}
					aria-label={told}
					onClick={() => props.onWave?.(at + 1)}
				/>
			);
		})}
	</span>
);
