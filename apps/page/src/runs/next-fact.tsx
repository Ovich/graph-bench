// A count of rows that opens them: the first, then at each press the next, whatever part of the range it is in.
import type { RunsPlace } from "./runs-place";
import { useNextOf } from "./use-reads-on";

export function NextFact(props: {
	place: RunsPlace;
	tone?: "err" | "warn";
	/** Those read that can be opened, of `all`. */
	keys: string[];
	all: number;
	words: string;
	opened?: string;
	onOpen: (key: string) => void;
	testId?: string;
}) {
	const { place, tone, keys, all } = props;
	const { toNext, isReading } = useNextOf(
		place,
		keys,
		all,
		props.opened,
		props.onOpen,
	);
	if (all === 0) return null;
	return (
		<span className={tone ? `fact ${tone}` : "fact"}>
			<button
				type="button"
				disabled={!place.earlier && keys.length === 0}
				title="open the next one"
				data-testid={props.testId}
				onClick={toNext}
			>
				{props.words}
				{isReading && ": reading the earlier runs…"}
			</button>
		</span>
	);
}
