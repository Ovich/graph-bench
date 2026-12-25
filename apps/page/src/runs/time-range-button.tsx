// The time shown, and the way to another: the few a person asks for in a word, or from a date and time to another.
import { useRef, useState } from "react";
import { useDismiss } from "../lib/dismiss";
import {
	boundsOf,
	localMinuteOf,
	RANGE_WORDS,
	rangeOf,
	rangeWordOf,
	rangeWordsOf,
	type TimeRange,
} from "./time-range";
import "./time-range-button.css";

export function TimeRangeButton(props: {
	range: TimeRange;
	onRange: (range: TimeRange) => void;
}) {
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const close = () => {
		setOpen(false);
		button.current?.focus();
	};
	useDismiss(open, root, () => setOpen(false));
	const choose = (range: TimeRange) => {
		props.onRange(range);
		setOpen(false);
		// the keys go back to the page
		button.current?.blur();
	};
	const words = rangeWordsOf(props.range, new Date());
	return (
		<div className="pick" ref={root} data-component="time-range">
			<button
				type="button"
				ref={button}
				className="pick-b"
				aria-haspopup="dialog"
				aria-expanded={open}
				title="the time shown; press for another"
				data-testid="time-range"
				onClick={() => setOpen((was) => !was)}
			>
				<b>{words}</b> <span aria-hidden="true">▾</span>
			</button>
			{open && (
				<div
					className="pick-menu"
					role="dialog"
					aria-label="the time shown"
					data-testid="time-range-menu"
				>
					{RANGE_WORDS.map((when) => {
						const isOn = "when" in props.range && props.range.when === when;
						return (
							<button
								key={when}
								type="button"
								className={isOn ? "pick-row on" : "pick-row"}
								aria-pressed={isOn}
								// biome-ignore lint/a11y/noAutofocus: the menu opens on what is chosen, as a menu does
								autoFocus={isOn}
								data-testid={`range-${when}`}
								onClick={() => choose({ when })}
							>
								{rangeWordOf(when)}
							</button>
						);
					})}
					<FromTo range={props.range} onRange={choose} onClose={close} />
				</div>
			)}
		</div>
	);
}

/** From and to, each a date and a time: they begin at what is shown. */
function FromTo(props: {
	range: TimeRange;
	onRange: (range: TimeRange) => void;
	onClose: () => void;
}) {
	const [typed, setTyped] = useState(() => shownAs(props.range, new Date()));
	const [problem, setProblem] = useState<string>();
	const field = (name: "from" | "to") => (
		<label>
			<span>{name}</span>
			<input
				type="datetime-local"
				value={typed[name]}
				max="9999-12-31T23:59"
				data-testid={`range-${name}`}
				onChange={(event) => {
					setTyped({ ...typed, [name]: event.target.value });
					setProblem(undefined);
				}}
			/>
		</label>
	);
	return (
		<form
			className="pick-between"
			onSubmit={(event) => {
				event.preventDefault();
				const read = rangeOf(typed.from, typed.to);
				if ("problem" in read) setProblem(read.problem);
				else props.onRange(read.range);
			}}
		>
			{field("from")}
			{field("to")}
			<div className="pick-end">
				<span role="alert" data-testid="range-problem">
					{problem}
				</span>
				<button type="submit" className="pick-show" data-testid="range-show">
					Show
				</button>
			</div>
		</form>
	);
}

/** What is shown as a from and a to: up to now while it goes on, and today where no day says it begins. */
function shownAs(range: TimeRange, now: Date): { from: string; to: string } {
	if (!("when" in range)) return range;
	const { from, to } = boundsOf(
		range.when === "everything" ? { when: "today" } : range,
		now,
	);
	return {
		from: localMinuteOf(new Date(from)),
		to: localMinuteOf(new Date(Math.min(Date.parse(to), now.getTime()))),
	};
}
