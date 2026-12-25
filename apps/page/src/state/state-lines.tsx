// The lines of the State view: a run's channels under its divider, each with what the run did to it and the steps that
// wrote it, in the groups the bench ranks them in; what a run left alone is folded where several runs are listed.
import type { RangeRun, RangeState } from "@graph-bench/contracts";
import { type ReactNode, useMemo } from "react";
import { useWidth } from "../lib/clock";
import { NameCell } from "../lib/name-cell";
import { isNamed, tickEvery } from "../lib/step-ticks";
import { ToolRow } from "../lib/tool-page";
import { type ListedRun, RunRows, type RunsPlace } from "../runs";
import {
	CAME_IN,
	type ChannelRow,
	changeBrief,
	NOT_CHANGED,
	NOT_WRITTEN,
	placeOf,
	type RootStep,
	stepWords,
	wordsOf,
} from "./state-rows";
import { NodeLink, type OnOpenNode } from "./step-tasks";

/** A channel of a run, or of one it called. */
export interface StateRow {
	/** Its own among every run's. */
	id: string;
	run: RangeRun;
	of: RangeState;
	steps: RootStep[];
	row: ChannelRow;
	/** The group it is listed in; none, what the run changed. */
	group?: string;
	/** Where several runs are listed it is folded under this key until pressed: what a run left alone. */
	fold?: string;
}

/** The step whose state is shown: of one run, by its place among the run's steps. */
export interface PickedStep {
	of: RangeState;
	at: number;
	/** That state is still being read: nothing is said of a value yet. */
	isReading: boolean;
}

export interface ListedState extends ListedRun<StateRow> {
	/** The first of its states with a step. */
	stepped?: { of: RangeState; steps: RootStep[] };
	/** Nothing can be said of any of its states: with several runs its line alone, which opens them all by this key. */
	quiet?: string;
}

/** Over a group's rows: its words, the run it called; pressed where its rows are folded. */
interface TitleLine {
	id: string;
	title: string;
	/** None on the line that names a run it called. */
	count?: number;
	fold?: { key: string; isFolded: boolean };
}
type Line = StateRow | TitleLine;

export const refOfState = (of: RangeState) => `${of.graphId}/${of.run}`;
const isTitle = (line: Line): line is TitleLine => "title" in line;

const FOLDED = new Set<string | undefined>([NOT_WRITTEN, NOT_CHANGED, CAME_IN]);

/** The rows with what they fold under: one key for a run nothing can be said of, one for each other state. */
export function withFolds(address: string, rows: StateRow[]) {
	const quiet =
		rows.length > 0 && rows.every(({ group }) => FOLDED.has(group))
			? address
			: undefined;
	return {
		...(quiet && { quiet }),
		rows: rows.map((row) =>
			FOLDED.has(row.group)
				? { ...row, fold: quiet ?? `${refOfState(row.of)} left` }
				: row,
		),
	};
}

function linesOf(
	{ rows, quiet }: Pick<ListedState, "rows" | "quiet">,
	isFolded: (key: string) => boolean,
): Line[] {
	if (quiet && isFolded(quiet)) return [];
	const lines: Line[] = [];
	for (const [index, each] of rows.entries()) {
		const before = rows[index - 1];
		const isNewRun = before !== undefined && before.of !== each.of;
		if (isNewRun || (!before && each.of.nestedRun))
			lines.push({
				id: `${refOfState(each.of)} called`,
				title: `called ${refOfState(each.of)}`,
			});
		const key = quiet ? undefined : each.fold;
		const fold = key && { key, isFolded: isFolded(key) };
		if (each.group && (isNewRun || before?.group !== each.group))
			lines.push({
				id: `${refOfState(each.of)} ${each.group}`,
				title: each.group,
				count: rows.filter(
					({ of, group }) => of === each.of && group === each.group,
				).length,
				...(fold && { fold }),
			});
		if (!fold || !fold.isFolded) lines.push(each);
	}
	return lines;
}

const nameOf = ({ of, row }: StateRow) => [
	...(of.nestedRun ? [of.graphId] : []),
	...(row.subgraph ? [row.subgraph] : []),
	row.channel,
];

export function ChannelList(props: {
	place: RunsPlace;
	shown: ListedState[];
	none: ReactNode;
	/** As many steps as the longest run has: a step is as wide in every run. */
	stepCount: number;
	picked?: PickedStep;
	isFolded: (key: string) => boolean;
	/** False under a filter: what it finds is shown. */
	isFoldable: boolean;
	onFold: (key: string) => void;
	onStep: (of: RangeState, index: number, row?: StateRow) => void;
	onOpenNode: OnOpenNode;
	opened?: string;
	onOpen: (row: StateRow) => void;
	wholeOf: (row: StateRow) => Promise<unknown>;
}) {
	const { shown, picked, isFolded, onFold } = props;
	const scroller = useWidth<HTMLDivElement>();
	const runs = useMemo(
		() =>
			shown.map(({ quiet, ...listed }) => ({
				...listed,
				rows: linesOf({ rows: listed.rows, quiet }, isFolded),
				...(quiet &&
					listed.says &&
					props.isFoldable && {
						says: {
							...listed.says,
							isOpen: !isFolded(quiet),
							onPress: () => onFold(quiet),
						},
					}),
			})),
		[shown, isFolded, onFold, props.isFoldable],
	);
	const isAlone = shown.length === 1;
	return (
		<RunRows<Line>
			runs={runs}
			place={props.place}
			scroller={scroller}
			keyOf={({ id }) => id}
			wholeOf={async (line) =>
				isTitle(line) ? undefined : props.wholeOf(line)
			}
			opened={props.opened}
			className={props.stepCount > 0 ? "state-list" : "state-list stepless"}
			style={{ "--steps": props.stepCount } as object}
			component="state-channels"
			none={props.none}
			head={(_, top) => {
				const alone = isAlone
					? (picked ?? (top as ListedRun<Line> & ListedState).stepped)
					: undefined;
				const steps = alone
					? (shown[0]?.rows.find((each) => each.of === alone.of)?.steps ?? [])
					: [];
				return (
					<>
						<span>channel</span>
						<span>
							{alone && picked
								? `value after step ${steps[picked.at]?.step.step}`
								: alone?.of.seeding
									? "value at the end"
									: "what the run changed"}
						</span>
						{alone ? (
							<StepsHead
								key={refOfState(alone.of)}
								name={refOfState(alone.of)}
								steps={steps}
								stepAt={picked?.at}
								stepCount={props.stepCount}
								onStep={(index) => props.onStep(alone.of, index)}
							/>
						) : (
							<StepsScale stepCount={isAlone ? 0 : props.stepCount} />
						)}
						<span className="col-by">written by</span>
					</>
				);
			}}
			row={(line) =>
				isTitle(line) ? (
					<GroupTitle line={line} onFold={props.onFold} />
				) : (
					<ChannelLine
						line={line}
						picked={picked?.of === line.of ? picked : undefined}
						open={line.id === props.opened}
						onStep={(index) => props.onStep(line.of, index, line)}
						onOpenNode={props.onOpenNode}
						onToggle={() => props.onOpen(line)}
					/>
				)
			}
		/>
	);
}

function GroupTitle(props: { line: TitleLine; onFold: (key: string) => void }) {
	const { title, count, fold } = props.line;
	const words = (
		<>
			{count !== undefined && <span>{count} </span>}
			{title}
		</>
	);
	return (
		<div className="state-group">
			{fold ? (
				<button
					type="button"
					aria-expanded={!fold.isFolded}
					onClick={() => props.onFold(fold.key)}
				>
					<i aria-hidden="true">{fold.isFolded ? "▸" : "▾"}</i> {words}
				</button>
			) : (
				words
			)}
		</div>
	);
}

/** Over several runs: their steps counted from each one's first, on the one scale all their marks stand on. */
function StepsScale({ stepCount }: { stepCount: number }) {
	const { ref, width } = useWidth<HTMLSpanElement>();
	const every = tickEvery(stepCount, width, stepCount);
	return (
		<span
			ref={ref}
			className="steps"
			title="steps, counted from each run's first; a mark says the step's own number"
			data-testid="steps-scale"
		>
			{Array.from({ length: stepCount > 1 ? stepCount : 0 }, (_, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a step is its place
				<i key={at}>
					<b>
						{at === 0
							? "step 1"
							: (at + 1) % every === 0 && at + 1 > 5 * Math.sign(every - 1)
								? at + 1
								: ""}
					</b>
				</i>
			))}
		</span>
	);
}

/** The steps of the one run listed, or of the one of its states whose step is shown: one stop for Tab, the arrows go along them. */
function StepsHead(props: {
	name: string;
	steps: RootStep[];
	stepAt?: number;
	stepCount: number;
	onStep: (index: number) => void;
}) {
	const { steps, stepAt, stepCount } = props;
	// as many numbers as fit the steps' room, the picked one always
	const { ref: head, width } = useWidth<HTMLSpanElement>();
	const every = tickEvery(stepCount, width, steps.at(-1)?.step.step ?? 0);
	const stop = stepAt ?? steps.length - 1;
	return (
		// biome-ignore lint/a11y/useSemanticElements: the steps stand in a column's head, over the marks they name
		<span
			ref={head}
			className="steps"
			role="group"
			aria-label={`the steps of ${props.name}`}
			title={`the steps of ${props.name}: press one for the state after it, ← → go along them`}
			onKeyDown={(event) => {
				const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
				if (by === undefined) return;
				event.preventDefault();
				const next = Math.max(0, Math.min(steps.length - 1, stop + by));
				event.currentTarget.querySelectorAll("button")[next]?.focus();
				if (next !== stepAt) props.onStep(next);
			}}
		>
			{steps.map(({ step }, index) => (
				<button
					type="button"
					key={step.checkpointId}
					tabIndex={index === stop ? 0 : -1}
					aria-pressed={index === stepAt}
					aria-label={`state after step ${step.step}, ${stepWords(step)}`}
					title={`step ${step.step}: ${stepWords(step)}`}
					onClick={() => props.onStep(index)}
				>
					<b>{isNamed(index, every, stepAt) ? step.step : ""}</b>
				</button>
			))}
		</span>
	);
}

function ChannelLine(props: {
	line: StateRow;
	picked?: PickedStep;
	open: boolean;
	onStep: (index: number) => void;
	onOpenNode: OnOpenNode;
	onToggle: () => void;
}) {
	const { of, row, steps } = props.line;
	const stepAt = props.picked?.at;
	const asValue = stepAt !== undefined || !changeBrief(row);
	const words =
		asValue && props.picked?.isReading && !row.subgraph
			? "—"
			: wordsOf(row, stepAt);
	// what it held before the run is known: the place that changed, before and after
	const place =
		!asValue && row.values?.old != null ? placeOf(row.change) : undefined;
	const quiet =
		asValue && (stepAt === undefined || !row.writtenAt.includes(stepAt));
	/** The last step this node wrote it at. */
	const stepOfWriter = (writer: string) => {
		const last = row.writtenAt.findLast((each) =>
			steps[each]?.step.nodes.includes(writer),
		);
		return last === undefined ? undefined : steps[last]?.step.step;
	};
	return (
		<ToolRow
			className={props.open ? "dt-row open" : "dt-row"}
			address={row.snapshot?.address ?? row.key}
			value={row.snapshot?.value}
			expanded={props.open}
			testId="state-row"
			component="state-channel-row"
			attributes={{
				"data-channel": row.channel,
				"data-open-key": props.line.id,
			}}
			onOpen={props.onToggle}
		>
			<NameCell path={nameOf(props.line)} />
			<span
				className={place ? "what at-place" : quiet ? "what still" : "what"}
				title={words}
			>
				{row.misfits.length > 0 && stepAt === undefined && (
					<em className="remark warn">other type</em>
				)}
				{place ? (
					<>
						{place.path && (
							<code>
								<bdi>{place.path}</bdi>
							</code>
						)}
						<span>{place.did}</span>
					</>
				) : (
					words
				)}
			</span>
			<span className="steps">
				{steps.length > 0 && (
					<i style={{ gridColumn: `1 / ${steps.length + 1}` }} />
				)}
				{stepAt !== undefined && (
					<i className="at" style={{ gridColumn: stepAt + 1 }} />
				)}
				{row.writtenAt.map((index) => {
					const step = steps[index]?.step;
					return (
						step && (
							<button
								type="button"
								key={step.checkpointId}
								style={{ gridColumn: index + 1 }}
								className="wrote"
								tabIndex={-1}
								title={`written at step ${step.step} by ${stepWords(step)}: open the write`}
								aria-label={`the write of ${row.channel} at step ${step.step}`}
								onClick={() => props.onStep(index)}
							/>
						)
					);
				})}
			</span>
			<span className="col-by" title={row.writers.join(", ")}>
				{row.subgraph
					? row.writers.join(", ")
					: row.writers.map((writer, index) => (
							<span key={writer}>
								{index > 0 && ", "}
								<NodeLink
									node={writer}
									step={stepOfWriter(writer)}
									onOpen={(node, at) => props.onOpenNode(of, node, at)}
								/>
							</span>
						))}
			</span>
		</ToolRow>
	);
}
