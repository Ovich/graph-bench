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
	const waveOf = (row: PairRow) => {
		// of the original's two judged together, the wave that brought the last
		const last = row.replays?.at(-1) ?? (place.get(row.id) ?? 0) + 1;
		return (
			waves.findIndex((added) =>
				added.some((each) => each.case === row.case && last <= each.to),
			) + 1
		);
	};
	const wave = new Map(
		byCase.flatMap(([, rows]) => rows.map((row) => [row.id, waveOf(row)])),
	);
	const ns = [...new Set(wave.values())].sort((one, other) => one - other);
	if (!ns.some(Boolean)) return whole;
	const unasked = byCase.filter(([, rows]) => !rows.length);
	const asked: Wave[] = ns.map((n) => ({
		...(n ? { n } : {}),
		byCase: byCase.flatMap(([name, rows]): CaseRows[] => {
			const its = rows.filter(({ id }) => wave.get(id) === n);
			return its.length ? [[name, its]] : [];
		}),
	}));
	return unasked.length ? [...asked, { byCase: unasked }] : asked;
}

/** How many replays these rows are: one each, or, of the original, those each names. */
export const replaysIn = (rows: readonly Pick<PairRow, "replays">[]): number =>
	rows.reduce((sum, { replays }) => sum + (replays?.length ?? 1), 0);

/** The pairs in the order they are listed: the one the keys step through. */
export const listedIn = (waves: readonly Wave[]): PairRow[] =>
	waves.flatMap(({ byCase }) => byCase.flatMap(([, rows]) => rows));

export function WaveBand({ n, byCase }: { n: number; byCase: CaseRows[] }) {
	const rows = byCase.flatMap(([, its]) => its);
	const unit = rows.some(({ replays }) => replays) ? "replay" : "pair";
	return (
		<h4
			className="wave-band"
			data-component="WaveBand"
			data-wave={n}
			tabIndex={-1}
			title={`${countOf(byCase.length, "case")}, ${countOf(replaysIn(rows), unit)}`}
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

/** `15 of 24 replays`; of a wave the original isn't judged on, that it isn't. */
export const waveCountOf = (
	{ done, of }: { done: number; of: number },
	unit?: string,
): string =>
	of ? `${done} of ${unit ? countOf(of, unit) : of}` : "not judged";

/** One segment a wave in a stage's bar, filled by how much of it is in; pressed, its cases. Its count is in the
 * stage's own tip. */
export const WaveSegments = (props: {
	waves: readonly { done: number; of: number }[];
	unit: string;
	/** The last is replayed still: one with nothing counted is to come, not done. */
	isMoreToCome?: boolean;
	onWave?: (n: number) => void;
}) => (
	<span className="wave-segments" data-component="WaveSegments">
		{props.waves.map(({ done, of }, at) => {
			const told = `Wave ${at + 1} · ${waveCountOf({ done, of }, props.unit)}`;
			return (
				<button
					// biome-ignore lint/suspicious/noArrayIndexKey: a wave is its place, never moved
					key={at}
					type="button"
					className={
						done >= of && (of || !props.isMoreToCome)
							? "done"
							: done
								? "now"
								: undefined
					}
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
