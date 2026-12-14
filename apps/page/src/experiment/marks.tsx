// The marks of the Experiments page. A check is written: how many of the idea's tries passed it, from how many of the
// original context's on the same recorded calls. With room, a line under the same scale places both shares, each mark as
// wide as one try: three of nine is a broad mark, sixty-five of sixty-eight a thin one. Nothing says which is better.
import type { Count } from "./idea-rows";

const partOf = ([pass, graded]: Count) => {
	const one = 100 / graded;
	const middle = pass * one;
	const left = Math.max(0, middle - one / 2);
	return { left, width: Math.min(100, middle + one / 2) - left };
};
const stretch = ({ left, width }: { left: number; width: number }) => ({
	left: `${left}%`,
	width: `${width}%`,
});

export function CheckFigures(props: {
	check: string;
	count?: Count;
	/** The original context's, on the same calls. */
	original?: Count;
	/** Which calls it counts, when not all. */
	on?: string;
	/** Opens the replies that did not pass; absent, the figures are only read. */
	onFailed?: () => void;
	/** Draws the two shares. */
	line?: boolean;
}) {
	const { check, count, original } = props;
	// a mark nobody gave is an empty cell: "not graded" beside a check's name reads as a mark
	if (!count?.[1]) return <span className="chk" />;
	const failed = count[1] - count[0];
	const figures = (
		<>
			<b>{count[0]}</b>/{count[1]}
		</>
	);
	return (
		<span className="chk">
			<span
				className={count[2] ? "chk-fig named" : "chk-fig"}
				title={
					[
						...(count[2]
							? [`the marks of ${count[2].by}; ${count[2].others}`]
							: []),
						...(props.on ? [props.on] : []),
					].join("\n") || undefined
				}
			>
				{props.onFailed && failed > 0 ? (
					<button
						type="button"
						title={`open the ${failed} that did not pass ${check}`}
						onClick={props.onFailed}
					>
						{figures}
					</button>
				) : (
					<span>{figures}</span>
				)}
				{count[2] && <small className="chk-by">by {count[2].by}</small>}
				{original?.[1] ? (
					<small className="chk-from">
						from {original[0]}/{original[1]}
					</small>
				) : null}
			</span>
			{props.line && (
				<span className="chk-line" aria-hidden="true">
					{original?.[1] ? <u style={stretch(partOf(original))} /> : null}
					<s style={stretch(partOf(count))} />
				</span>
			)}
		</span>
	);
}

/** A reply's mark: `✓ short` for a check named, `✓ passed` or `✕ not passed` for the overall one. */
export const markWords = (grade: { check?: string; pass: boolean }): string =>
	grade.check
		? `${grade.pass ? "✓" : "✕"} ${grade.check}`
		: grade.pass
			? "✓ passed"
			: "✕ not passed";

/** `0.55×`: the median of each reply's length against the original context's on the same call. */
export const ratioWords = (ratio: number | undefined): string =>
	ratio === undefined ? "—" : `${ratio.toFixed(ratio < 9.95 ? 2 : 0)}×`;

/** The axis ends at twice the original's length; a longer reply stands at the end. */
const LENGTH_MAX = 2;

/** Every reply's length, a tick each, against the original's median in the middle: drawn where no grade says more. */
export function LengthMark(props: { lengths: number[]; words: string }) {
	return (
		<span className="len" title={props.words}>
			{props.lengths.length > 0 && <u />}
			{props.lengths.map((length, index) => (
				<s
					// biome-ignore lint/suspicious/noArrayIndexKey: the tries in order, equal lengths repeat
					key={index}
					style={{
						left: `${(Math.min(length, LENGTH_MAX) / LENGTH_MAX) * 100}%`,
					}}
				/>
			))}
		</span>
	);
}
