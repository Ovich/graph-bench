// A version's waves in its stages (each line that asked for more cases or more replays is one): how much of each is in, and
// the cases it brought, found from there.
import type { PairRow, WaveCase } from "@graph-bench/contracts";
import "./wave-segments.css";

/** The wave that brought a pair, from 1; 0 where none is known to. */
export function waveOf(
	row: PairRow,
	pairs: readonly PairRow[],
	waves: readonly (readonly WaveCase[])[] = [],
): number {
	const place = pairs
		.filter((each) => each.case === row.case)
		.findIndex(({ id }) => id === row.id);
	// of the original's two judged together, the wave that brought the last
	const last = row.replays?.at(-1) ?? place + 1;
	return (
		waves.findIndex((added) =>
			added.some((each) => each.case === row.case && last <= each.to),
		) + 1
	);
}

/** How many replays these rows are: one each, or, of the original, those each names. */
export const replaysIn = (rows: readonly Pick<PairRow, "replays">[]): number =>
	rows.reduce((sum, { replays }) => sum + (replays?.length ?? 1), 0);

/** The first listed of the cases a wave brought, up and given the keyboard, from its segment above. */
export function showWave(
	list: HTMLElement | null,
	wave: readonly WaveCase[] = [],
) {
	const its = [
		...(list?.querySelectorAll<HTMLElement>("[data-case]") ?? []),
	].find((each) => wave.some(({ case: name }) => name === each.dataset.case));
	its?.scrollIntoView({ block: "start", behavior: "smooth" });
	its
		?.querySelector<HTMLElement>("[data-pair]")
		?.focus({ preventScroll: true });
}

/** `15 of 24 replays`; of a wave the original isn't judged on, that it isn't. */
export const waveCountOf = (
	{ done, of }: { done: number; of: number },
	unit?: string,
): string => (of ? `${done} of ${of}${unit ? ` ${unit}` : ""}` : "not judged");

/** One segment a wave in a stage's bar, filled by how much of it is in; pressed, its cases. Its count is in the
 * stage's own tip. */
export const WaveSegments = (props: {
	waves: readonly { done: number; of: number }[];
	unit: string;
	/** How far the last one's work is, in percent, where it moves before its count does. */
	lastShare?: number;
	/** The last is replayed still: one with nothing counted is to come, not done. */
	isMoreToCome?: boolean;
	onWave?: (n: number) => void;
}) => (
	<span className="wave-segments" data-component="WaveSegments">
		{props.waves.map(({ done, of }, at) => {
			const share = Math.max(
				of ? (100 * done) / of : 0,
				at === props.waves.length - 1 && done < of ? (props.lastShare ?? 0) : 0,
			);
			const told = `Wave ${at + 1} · ${waveCountOf({ done, of }, props.unit)}`;
			return (
				<button
					// biome-ignore lint/suspicious/noArrayIndexKey: a wave is its place, never moved
					key={at}
					type="button"
					className={
						done >= of && (of || !props.isMoreToCome)
							? "done"
							: share
								? "now"
								: undefined
					}
					style={
						{
							"--share": `${share}%`,
						} as React.CSSProperties
					}
					aria-label={told}
					onClick={() => props.onWave?.(at + 1)}
				/>
			);
		})}
	</span>
);
