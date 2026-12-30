// The call labs (prototype `call-lab`): the list of them, and one lab, which shows what the model was sent, one column or
// two, and the answers it gave. What the agent put there, and Run.
import type { LabList } from "@graph-bench/contracts";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Loading } from "../lib/loading";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { useTopLineEnd } from "../lib/top-line-end";
import { useRetriedRead } from "../lib/use-read-json";
import { Divider } from "./divider";
import { LabsList } from "./labs-list";
import { OneCall } from "./one-call";
import { useLabPage } from "./use-lab";
import "./call-lab.css";

/** The least the context is left with. */
const CONTEXT_MIN_PX = 40;
/** The share of the height the context starts with, in percent: `call-lab.css`' row. */
const CONTEXT_SHARE = 45;
/** From the pointer to the context's end: half the divider. */
const DIVIDER_HALF_PX = 7;

export function CallLabScreen(props: {
	name?: string;
	liveSeq: number;
	onLab: (name: string) => void;
	onList: () => void;
	/** A call or a replay, at the page address the bench gives. */
	onLink: (address: string) => void;
}) {
	const topLineEnd = useTopLineEnd();
	const isList = props.name === undefined;
	const list = useRetriedRead<LabList>(
		isList ? "/api/labs" : undefined,
		props.liveSeq,
	);
	const one = useLabPage(props.name, props.liveSeq);
	const { reading, retry } = isList ? list : one;
	const screen = useKeptFocus(props.name);
	return (
		<div
			ref={screen}
			className={one.page ? "clab lab-screen boxed" : "clab lab-screen"}
			data-testid="call-lab-screen"
			data-component={isList ? undefined : "CallLab"}
		>
			<nav className="lab-crumbs">
				{isList ? (
					<b>Call labs</b>
				) : (
					<>
						<button type="button" className="lab-link" onClick={props.onList}>
							Call labs
						</button>
						<span className="faint">›</span>
						<code>{props.name}</code>
					</>
				)}
				{topLineEnd}
			</nav>
			{one.isMissing ? (
				<LabMissing name={props.name ?? ""} />
			) : one.page ? (
				<Columns
					key={one.page.name}
					page={one.page}
					onRan={one.retry}
					onLink={props.onLink}
				/>
			) : !reading ? (
				<Loading what="reading the call…" />
			) : "problem" in reading ? (
				isNotThere(reading.problem) && props.name ? (
					<LabMissing name={props.name} />
				) : (
					<ReadProblem
						testId="lab-problem"
						what={props.name ? `Lab ${props.name}` : "The call labs"}
						problem={reading.problem}
						onRetry={retry}
					/>
				)
			) : isList ? (
				<div className="clab-in">
					<LabsList
						labs={(reading.value as LabList).labs}
						onOpen={props.onLab}
					/>
				</div>
			) : null}
		</div>
	);
}

/**
 * Keeps the keyboard's place between the list and a lab: from a row to the lab's way back, and back to that row, once
 * it is drawn.
 */
function useKeptFocus(name: string | undefined) {
	const screen = useRef<HTMLDivElement>(null);
	const shown = useRef(name);
	const wanted = useRef<string>(undefined);
	useEffect(() => {
		const was = shown.current;
		if (was !== name) {
			shown.current = name;
			wanted.current =
				name === undefined
					? `[data-testid="lab-row-${CSS.escape(was ?? "")}"]`
					: ".lab-crumbs .lab-link";
		}
		if (!wanted.current) return;
		const target = screen.current?.querySelector<HTMLElement>(wanted.current);
		if (!target) return;
		target.focus();
		wanted.current = undefined;
	});
	return screen;
}

/** The lab's one or two columns, the divider over both. */
function Columns(props: {
	page: NonNullable<ReturnType<typeof useLabPage>["page"]>;
	onRan: () => void;
	onLink: (address: string) => void;
}) {
	const { columns } = props.page;
	const [dragged, setDragged] = useState<{ px: number; share: number }>();
	const height = dragged?.px;
	const boxes = useRef<HTMLDivElement>(null);
	const move = (y: number) => {
		const top =
			boxes.current?.querySelector(".clab-context")?.getBoundingClientRect()
				.top ?? 0;
		const px = Math.max(CONTEXT_MIN_PX, y - top - DIVIDER_HALF_PX);
		const whole = boxes.current?.clientHeight || px;
		setDragged({
			px,
			share: Math.min(100, Math.round((px / whole) * 100)),
		});
	};
	return (
		<div
			ref={boxes}
			className={columns.length > 1 ? "clab-boxes two" : "clab-boxes"}
			style={
				(height === undefined
					? {}
					: { "--context": `minmax(0, ${height}px)` }) as CSSProperties
			}
		>
			{columns.map((column, at) => (
				<OneCall
					// a lab's first column stays the same one as its edit comes beside it
					key={`${column.lab}/${columns.slice(0, at).filter((each) => each.lab === column.lab).length}`}
					column={column}
					at={at}
					onRan={props.onRan}
					onLink={props.onLink}
				/>
			))}
			<Divider
				share={dragged?.share ?? CONTEXT_SHARE}
				onMove={move}
				onReset={() => setDragged(undefined)}
			/>
		</div>
	);
}

function LabMissing(props: { name: string }) {
	return (
		<div className="lab-empty" data-testid="lab-missing">
			<b>No lab {props.name}</b>
			<span className="faint">
				Pick one from the call labs, or ask your agent to make one from a
				recorded call.
			</span>
		</div>
	);
}
