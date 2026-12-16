// A text that changed, its old and its new read in one line: the words gone and the words that came marked, a little of
// what they share around them.
import "./text-change.css";

/** Characters kept of what both texts share, on each side of a change. */
const AROUND = 34;
/** Word pairs past which what lies between the texts' common ends is shown gone, then come. */
const WORD_PAIRS_MAX = 160_000;

interface Piece {
	how: "same" | "gone" | "came";
	text: string;
}

/** The words kept, gone and new between two texts, in reading order: their common ends, and between, their longest common run. */
export function wordDiff(old: string, now: string): Piece[] {
	const left = old.split(/(?<=\s)/);
	const right = now.split(/(?<=\s)/);
	const pieces: Piece[] = [];
	const add = (how: Piece["how"], text = "") => {
		const last = pieces.at(-1);
		if (last?.how === how) last.text += text;
		else if (text) pieces.push({ how, text });
	};
	const shorter = Math.min(left.length, right.length);
	let start = 0;
	while (start < shorter && left[start] === right[start]) start++;
	let end = 0;
	while (end < shorter - start && left.at(-1 - end) === right.at(-1 - end))
		end++;
	add("same", left.slice(0, start).join(""));
	const tail = left.slice(left.length - end).join("");
	const gone = left.slice(start, left.length - end);
	const came = right.slice(start, right.length - end);
	if (gone.length * came.length > WORD_PAIRS_MAX) {
		add("gone", gone.join(""));
		add("came", came.join(""));
		add("same", tail);
		return pieces;
	}
	const width = came.length + 1;
	const common = new Uint16Array((gone.length + 1) * width);
	const at = (i: number, j: number) => common[i * width + j] ?? 0;
	for (let i = gone.length - 1; i >= 0; i--)
		for (let j = came.length - 1; j >= 0; j--)
			common[i * width + j] =
				gone[i] === came[j]
					? at(i + 1, j + 1) + 1
					: Math.max(at(i + 1, j), at(i, j + 1));
	let i = 0;
	let j = 0;
	while (i < gone.length || j < came.length) {
		if (i < gone.length && j < came.length && gone[i] === came[j]) {
			add("same", gone[i++]);
			j++;
		} else if (
			i < gone.length &&
			(j >= came.length || at(i + 1, j) >= at(i, j + 1))
		)
			add("gone", gone[i++]);
		else add("came", came[j++]);
	}
	add("same", tail);
	return pieces;
}

/** A text's old and new in one line of reading; long stretches they share are cut. */
export function TextChange(props: { old: string; now: string }) {
	const pieces = wordDiff(props.old, props.now);
	const cut = (text: string, index: number) => {
		if (text.length <= AROUND * 2) return text;
		const head = index === 0 ? "" : text.slice(0, AROUND);
		const tail = index === pieces.length - 1 ? "" : text.slice(-AROUND);
		return `${head}…${tail}`;
	};
	return (
		<span className="textchange">
			{pieces.map((piece, index) =>
				piece.how === "same" ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: pieces are positional
					<span key={index}>{cut(piece.text, index)}</span>
				) : piece.how === "gone" ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: pieces are positional
					<del key={index}>{piece.text}</del>
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: pieces are positional
					<ins key={index}>{piece.text}</ins>
				),
			)}
		</span>
	);
}
