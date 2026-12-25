// What was done to an item, as every store list says it: `+` in the ok colour, `−` in the error colour, `~` in ink, the
// warning colour only for a read outside the seed.
import { type RowWords, SEARCHED_OUTSIDE_WORDS } from "./store-rows";
import "./marked-words.css";

const MARK_CLASS = { "+": "add", "~": "edit", "−": "del" } as const;

export function MarkedWords(props: {
	words: RowWords;
	miss?: boolean;
	/** A search outside the seed that found items (T112): its own mark, never a miss's. */
	outside?: boolean;
}) {
	const { mark, text, rest, quiet } = props.words;
	const whole = [mark, text, rest].filter(Boolean).join(" ");
	return (
		<span className={quiet ? "what still" : "what"} title={whole}>
			{props.miss && (
				<em
					className="remark warn"
					title="read outside the seed: on replay, nothing is there to find"
				>
					miss
				</em>
			)}
			{props.outside && <OutsideRemark />}
			{mark && <b className={`store-mark ${MARK_CLASS[mark]}`}>{mark}</b>}
			{text}
			{rest && <span className="store-rest"> {rest}</span>}
		</span>
	);
}

/** The mark of a search outside the seed that found items, the CLI's words on it (T112). */
export function OutsideRemark() {
	return (
		<em
			className="remark outside"
			title={`searched outside the seed: ${SEARCHED_OUTSIDE_WORDS}`}
		>
			outside the seed
		</em>
	);
}
