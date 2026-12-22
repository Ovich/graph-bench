// An item's address in a row, and what was done to it, as every store list says them: the namespace's segments, the
// ones every row shares dropped below 1000 px (the first and the key always kept), the namespace cut before the key is; `+` in the ok colour, `−` in the
// error colour, `~` in ink, the warning colour only for a read outside the seed.
import { type RowWords, SEARCHED_OUTSIDE_WORDS } from "./store-rows";
import "./address-cell.css";

export function AddressCell(props: {
	segments: readonly string[];
	/** The segments every row shares, by their place: the narrow list drops them. */
	shared?: ReadonlySet<number>;
	name: string;
	/** Before the address, quiet: `search`. */
	lead?: string;
}) {
	const { segments, shared } = props;
	const whole = [...segments, props.name].join(" › ");
	return (
		<span className="namecell store-address" title={whole}>
			<code>
				{(props.lead || segments.length > 0) && (
					<i className="store-at">
						{props.lead && `${props.lead} `}
						{segments.map((segment, at) => (
							<span
								// biome-ignore lint/suspicious/noArrayIndexKey: a segment is known by its place
								key={at}
								className={at > 0 && shared?.has(at) ? "shared" : undefined}
							>
								{segment}
								{at < segments.length - 1 || props.name ? " › " : ""}
							</span>
						))}
					</i>
				)}
				<span className="store-key">{props.name}</span>
			</code>
		</span>
	);
}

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
