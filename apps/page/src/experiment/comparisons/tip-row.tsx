// A row of the lists is one line of identifiers and figures; pointed at for a moment, or reached by a key, its tip says in
// words what it is of. And the lines between rows: the day, a rubric that changed.
import { type ReactNode, useEffect, useRef } from "react";
import { Tip, type TipPlace, useTip } from "../../lib/explained";
import { momentOf } from "../../lib/local-time";
import { ToolRow } from "../../lib/tool-page";

const WIDE = 400;
const AFTER_MS = 350;

export function TipRow(props: {
	rowKey: string;
	className?: string;
	address?: string;
	open: boolean;
	testId: string;
	component: string;
	tip: ReactNode;
	/** Told while it is pointed at, for what lights up elsewhere. */
	pointing?: { onMouseEnter: () => void; onMouseLeave: () => void };
	onOpen: () => void;
	children: ReactNode;
}) {
	const { pointing } = props;
	const holder = useRef<HTMLDivElement>(null);
	const later = useRef<ReturnType<typeof setTimeout>>(undefined);
	const { at, show, hide } = useTip<TipPlace>();
	const open = () => {
		const row = holder.current?.firstElementChild;
		const box = row?.getBoundingClientRect();
		const last = row?.lastElementChild?.getBoundingClientRect();
		if (!box || !last) return;
		// beside the figures where there is room, so that it covers no row; else under the row
		const beside = window.innerWidth - last.right > WIDE + 40;
		const left = beside
			? last.right + 24
			: Math.min(box.left + 16, window.innerWidth - WIDE - 12);
		const isLow = box.bottom > window.innerHeight - 220;
		show(
			isLow
				? {
						left,
						bottom: window.innerHeight - (beside ? box.bottom : box.top - 4),
					}
				: { left, top: beside ? box.top : box.bottom + 4 },
		);
	};
	const leave = () => {
		clearTimeout(later.current);
		hide();
	};
	useEffect(() => () => clearTimeout(later.current), []);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the row inside has the keys and the press; this only shows its tip.
		<div
			ref={holder}
			onMouseEnter={() => {
				pointing?.onMouseEnter();
				later.current = setTimeout(open, AFTER_MS);
			}}
			onMouseLeave={() => {
				pointing?.onMouseLeave();
				leave();
			}}
			onFocus={(event) => {
				if (event.target.matches(":focus-visible")) open();
			}}
			onBlur={leave}
			onClickCapture={leave}
		>
			<ToolRow
				className={["cp-item", props.open && "open", props.className]
					.filter(Boolean)
					.join(" ")}
				address={props.address}
				expanded={props.open}
				testId={props.testId}
				component={props.component}
				attributes={{ "data-open-key": props.rowKey }}
				onOpen={props.onOpen}
			>
				{props.children}
			</ToolRow>
			{at && (
				<Tip at={at} width={WIDE}>
					{props.tip}
				</Tip>
			)}
		</div>
	);
}

/** Of a moment in a row, the time alone: its day stands over it. */
export const RowTime = (props: { at: string }) => (
	<time className="c-time" dateTime={props.at}>
		{momentOf(props.at).time}
	</time>
);

const DAY = new Intl.DateTimeFormat([], { day: "numeric", month: "short" });
const dayOf = (at: string) => DAY.format(new Date(at));
/** The day once, over its first row; it stays at the top while its rows go by. */
export const DayLine = (props: { at: string; above?: string }) =>
	props.above && dayOf(props.above) === dayOf(props.at) ? null : (
		<p className="day-line">{dayOf(props.at)}</p>
	);
