// A row of the lists is one line of identifiers and figures; pointed at for a moment, or reached by a key, its tip says in
// words what it is of. And the lines between rows: the day, a rubric that changed.
import { type ReactNode, useEffect, useRef } from "react";
import { Tip, type TipPlace, useTip } from "../../lib/explained";
import { momentOf } from "../../lib/local-time";
import { ToolRow } from "../../lib/tool-page";

const WIDE = 400;
const LEAST = 230;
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
	pointing?: {
		onMouseEnter: () => void;
		onMouseLeave: () => void;
		onFocus?: () => void;
	};
	onOpen: () => void;
	children: ReactNode;
}) {
	const { pointing } = props;
	const holder = useRef<HTMLDivElement>(null);
	const later = useRef<ReturnType<typeof setTimeout>>(undefined);
	const pointer = useRef(0);
	const { at, show, hide } = useTip<TipPlace & { width: number }>();
	const open = () => {
		const row = holder.current?.firstElementChild;
		const box = row?.getBoundingClientRect();
		const end = row?.lastElementChild;
		const last = end?.getBoundingClientRect();
		if (!box || !end || !last) return;
		// after the last figure, over no row, if narrower; else under the row, right of what the rows around it found
		const room = window.innerWidth - last.right - 36;
		const beside = room >= LEAST;
		const found = row?.querySelector(".c-diff, .c-step") ?? end;
		const left = beside
			? last.right + 24
			: Math.min(
					Math.max(
						pointer.current + 16,
						found.getBoundingClientRect().right + 8,
					),
					window.innerWidth - WIDE - 12,
				);
		const width = beside ? Math.min(WIDE, room) : WIDE;
		const isLow = box.bottom > window.innerHeight - 220;
		show(
			isLow
				? {
						left,
						width,
						bottom: window.innerHeight - (beside ? box.bottom : box.top - 4),
					}
				: { left, width, top: beside ? box.top : box.bottom + 4 },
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
			onMouseMove={(event) => {
				pointer.current = event.clientX;
			}}
			onMouseEnter={() => {
				pointing?.onMouseEnter();
				later.current = setTimeout(open, AFTER_MS);
			}}
			onMouseLeave={() => {
				pointing?.onMouseLeave();
				leave();
			}}
			onFocus={(event) => {
				if (!event.target.matches(":focus-visible")) return;
				open();
				pointing?.onFocus?.();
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
				<Tip at={at} width={at.width}>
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
