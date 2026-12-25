// The State view over a range: run by run, every channel on one line, at which steps the run wrote it, and its value, at
// the run's end or after a step of it. A step is pressed in the head, a write where it stands, a channel anywhere on its
// line; the channel opens beside or under the list with its change, its value and every write of it. From a write the
// page leads to the node's task on Graph and to the model calls it made. A run whose steps were not recorded lists what
// it was given and what it ended with.
import type {
	RangeRun,
	RangeState,
	RangeStateTotals,
	StateSnapshot,
} from "@graph-bench/contracts";
import { useCallback, useMemo, useState } from "react";
import type { FromClient } from "../attention";
import type { CallPlace } from "../calls";
import { countOf } from "../lib/amount-words";
import type { StateOpened } from "../lib/kept";
import { Fact, matchesFilter } from "../lib/tool-page";
import { useReadJson } from "../lib/use-read-json";
import {
	isAppStartedRun,
	type RangeReading,
	type RunsPlace,
	RunsTool,
	useNextOf,
	useOpenedOfRun,
} from "../runs";
import {
	ChannelList,
	foldKeyOf,
	type ListedState,
	type PickedStep,
	refOfState,
	type StateRow,
} from "./state-lines";
import {
	changeBrief,
	channelRowsOf,
	groupsOf,
	type RootStep,
	rootStepsOf,
	valueThenOf,
	valueThenWords,
	wordsOf,
} from "./state-rows";
import {
	OpenedChannel,
	snapshotPathOf,
	useStateLinks,
	wholeValueOf,
} from "./state-whole";
import { type OnOpenNode, StepTasks } from "./step-tasks";
import "./state-tool.css";

/** A run of this few channels listed alone opens its first one: the page is never one line on an empty sheet. */
const FEW_ROWS = 5;

type ChannelsOf = RangeStateTotals["channels"];

const idOf = (of: RangeState, channel: string) =>
	`${refOfState(of)}/state:${channel}`;

/** The rows of one state, in their groups; `end`: the values shown, the run's last ones. */
function rowsOf(
	run: RangeRun,
	of: RangeState,
	steps: RootStep[],
	channels: ChannelsOf,
	end = of.end,
): StateRow[] {
	const view = {
		channels: channels[of.graphId] ?? [],
		mismatches: of.mismatches,
	};
	return groupsOf(
		channelRowsOf(view, of, steps, end),
		of.stepsRecorded,
	).flatMap(({ title, rows }) =>
		rows.map((row) => ({
			id: idOf(of, row.key),
			run,
			of,
			steps,
			row,
			...(title && { group: title }),
		})),
	);
}

/** A run's list as made from its states, kept while both are the same. */
const listedFrom = new WeakMap<
	RangeState[],
	{ schema: string; listed: ListedState }
>();

function listedOf(
	run: RangeRun,
	states: RangeState[],
	channels: ChannelsOf,
	/** The channels in words: another read of the same schema is the same. */
	schema: string,
	nothing: string | undefined,
): ListedState {
	if (states.length === 0)
		return {
			run,
			rows: [],
			spanMs: 1,
			says: { words: nothing ?? "nothing of its state recorded" },
		};
	const held = listedFrom.get(states);
	if (held?.schema === schema && held.listed.run === run) return held.listed;
	const made = states.map((of) => ({ of, steps: rootStepsOf(of) }));
	const stepped = made.find(({ steps }) => steps.length > 0);
	const why =
		states[0]?.stepsOut ?? (isAppStartedRun(run) ? "run by the app" : "");
	const listed: ListedState = {
		run,
		rows: made.flatMap(({ of, steps }) => rowsOf(run, of, steps, channels)),
		spanMs: 1,
		...(stepped && { stepped }),
		...(!states[0]?.stepsRecorded && {
			says: {
				words: `steps not recorded${why && `: ${why}`}`,
				title: "listed: what it was given and what it ended with",
			},
		}),
	};
	listedFrom.set(states, { schema, listed });
	return listed;
}

export function StateTool(props: {
	place: RunsPlace;
	range: RangeReading<"state">;
	liveSeq: number;
	/** Opened from a Client `change` row: the write it names (one-design#D13). */
	fromClient?: FromClient;
	onBackToClient: () => void;
	onOpenCall: (call: CallPlace) => void;
	onOpenNode: OnOpenNode;
}) {
	const { place, liveSeq, fromClient } = props;
	const { answer } = props.range;
	const { at } = place;
	const [kept, setOpened] = useOpenedOfRun<StateOpened>("state", place);
	const opened: StateOpened | undefined =
		kept ??
		(fromClient && { step: fromClient.step, channel: fromClient.channel });
	const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
	const totals = answer?.totals;
	const schema = JSON.stringify(totals?.channels ?? {});
	const read = useMemo(
		() =>
			answer?.runs.map((run) =>
				listedOf(
					run,
					answer.rows[run.address] ?? [],
					answer.totals.channels,
					schema,
					answer.nothing[run.address],
				),
			),
		[answer, schema],
	);
	/** The state the address is at, and whose step and channel are opened. */
	const standing = useMemo(
		() =>
			at &&
			read
				?.flatMap(({ rows }) => rows)
				.find(({ of }) => of.graphId === at.graphId && of.run === at.run),
		[read, at],
	);
	const steps = standing?.steps ?? [];
	const found = steps.findIndex(({ step }) => step.step === opened?.step);
	const stepAt = opened?.step === undefined || found < 0 ? undefined : found;
	const snapshot = useReadJson<StateSnapshot>(
		standing && stepAt !== undefined
			? snapshotPathOf(standing.of, steps[stepAt])
			: undefined,
		liveSeq,
	);
	const then =
		snapshot && "value" in snapshot ? snapshot.value.rows : undefined;
	const picked = useMemo(
		(): PickedStep | undefined =>
			standing && stepAt !== undefined
				? { of: standing.of, at: stepAt, isReading: then === undefined }
				: undefined,
		[standing, stepAt, then],
	);
	// the run whose step is shown lists its values then
	const runs = useMemo(
		() =>
			picked && then && answer
				? read?.map((listed) =>
						listed.rows.some(({ of }) => of === picked.of)
							? {
									...listed,
									rows: [...Map.groupBy(listed.rows, ({ of }) => of)].flatMap(
										([of, rows]) =>
											of === picked.of
												? rowsOf(
														listed.run,
														of,
														rows[0]?.steps ?? [],
														answer.totals.channels,
														then,
													)
												: rows,
									),
								}
							: listed,
					)
				: read,
		[read, picked, then, answer],
	);
	const rows = useMemo(() => (runs ?? []).flatMap(({ rows }) => rows), [runs]);
	const only = runs?.length === 1 ? runs[0] : undefined;
	const row =
		opened?.channel === undefined
			? only && !place.earlier && only.rows.length <= FEW_ROWS && !at?.pane
				? only.rows[0]
				: undefined
			: standing &&
				rows.find(({ id }) => id === idOf(standing.of, opened.channel ?? ""));
	const channelNow = row?.row.key ?? null;
	const openIn = (of: RangeState, next: StateOpened) =>
		setOpened({ graphId: of.graphId, name: of.run }, next);
	const close = () =>
		row && openIn(row.of, { step: opened?.step, channel: null });
	const open = (line: StateRow) =>
		openIn(line.of, {
			channel: line.row.key,
			...(line.of === picked?.of && { step: opened?.step }),
		});
	const links = useStateLinks(
		picked?.of ?? (row?.of.stepsRecorded ? row.of : undefined),
		liveSeq,
		{
			pickedCall: at?.call,
			onStep: (of, step) => openIn(of, { channel: channelNow, step }),
			onOpenNode: props.onOpenNode,
			onOpenCall: props.onOpenCall,
		},
	);
	const isSeveral = (runs?.length ?? 0) > 1;
	const openedFold = row && foldKeyOf(row);
	const isFolded = useCallback(
		(key: string) => isSeveral && !unfolded.has(key) && key !== openedFold,
		[isSeveral, unfolded, openedFold],
	);
	const stepCount = useMemo(
		() => Math.max(1, ...rows.map(({ steps }) => steps.length)),
		[rows],
	);
	const step = picked && steps[picked.at];
	return (
		<RunsTool<StateRow, ListedState>
			name="state"
			noun="channel"
			place={place}
			runs={runs}
			problem={props.range.problem}
			totals={totals}
			facts={
				totals && (
					<StateFacts
						totals={totals}
						only={
							totals.runs === 1
								? answer?.rows[only?.run.address ?? ""]?.[0]
								: undefined
						}
						place={place}
						misfits={rows.filter((each) => each.row.misfits.length > 0)}
						opened={row?.id}
						onOpen={(line) => openIn(line.of, { channel: line.row.key })}
					/>
				)
			}
			isNarrowed={false}
			onWiden={() => undefined}
			isShown={({ row: each, of }, filter) =>
				matchesFilter(
					filter,
					each.channel,
					each.subgraph ?? "",
					of.nestedRun ?? "",
					changeBrief(each) ?? "",
					valueThenWords(
						valueThenOf(each, of === picked?.of ? picked.at : undefined),
					),
					...each.writers,
				)
			}
			// the pane starts at its top again when the step changes, as when another channel opens
			keyOf={({ id }) => id}
			isOpenable={(each, isNarrowed) => {
				const key = foldKeyOf(each);
				return isNarrowed || !key || !isFolded(key);
			}}
			opened={row}
			onOpen={(line) => (line ? open(line) : close())}
			pane={{
				label: "the channel opened",
				title: ({ row: each, of }) => (
					<>
						<span>
							{of.nestedRun && `${of.graphId} › `}
							{each.subgraph && `${each.subgraph} › `}
							{each.channel}
						</span>
						<small>
							{wordsOf(each, of === picked?.of ? picked.at : undefined)}
						</small>
					</>
				),
				body: (line) => (
					<OpenedChannel
						key={`${line.id} ${line.of === picked?.of ? picked.at : ""}`}
						line={line}
						stepAt={line.of === picked?.of ? picked.at : undefined}
						links={links}
						liveSeq={liveSeq}
					/>
				),
			}}
		>
			{(shown, openKey, none) => (
				<>
					{fromClient && (
						<div className="stepbar" data-component="from-client">
							<span>
								From Client, event {fromClient.row}: the write of{" "}
								<b>{fromClient.channel}</b> at step {fromClient.step}.
							</span>
							<button type="button" onClick={props.onBackToClient}>
								back to Client
							</button>
						</div>
					)}
					{picked && step && (
						<StepTasks
							step={step}
							run={isSeveral ? refOfState(picked.of) : undefined}
							links={links}
							onEnd={() => openIn(picked.of, { channel: channelNow })}
							onChannel={(channel) =>
								openIn(picked.of, { step: opened?.step, channel })
							}
						/>
					)}
					<ChannelList
						place={place}
						shown={shown}
						none={none}
						stepCount={stepCount}
						picked={picked}
						isFolded={shown === runs ? isFolded : NEVER}
						onFold={(key) =>
							setUnfolded((held) => {
								const next = new Set(held);
								if (!next.delete(key)) next.add(key);
								return next;
							})
						}
						onStep={(of, index, line) => {
							const isShown = of === picked?.of && index === picked.at && !line;
							const all = line?.steps ?? stepsIn(runs, of);
							openIn(of, {
								channel: line?.row.key ?? (row?.of === of ? row.row.key : null),
								step: isShown ? undefined : all[index]?.step.step,
							});
						}}
						onOpenNode={props.onOpenNode}
						opened={openKey}
						onOpen={(line) => (line.id === openKey ? close() : open(line))}
						wholeOf={(line) =>
							wholeValueOf(line, line.of === picked?.of ? picked.at : undefined)
						}
					/>
				</>
			)}
		</RunsTool>
	);
}

const NEVER = () => false;

const stepsIn = (runs: ListedState[] | undefined, of: RangeState): RootStep[] =>
	runs?.flatMap(({ rows }) => rows).find((each) => each.of === of)?.steps ?? [];

/** What the runs did to their state together; of a run alone, what it changed. */
function StateFacts(props: {
	totals: RangeStateTotals;
	only?: RangeState;
	place: RunsPlace;
	misfits: StateRow[];
	opened?: string;
	onOpen: (row: StateRow) => void;
}) {
	const { totals, only, misfits } = props;
	const { toNext, isReading } = useNextOf(
		props.place,
		misfits.map(({ id }) => id),
		totals.mismatches,
		props.opened,
		(id) => {
			const row = misfits.find((each) => each.id === id);
			if (row) props.onOpen(row);
		},
	);
	const steps = only ? rootStepsOf(only).length : 0;
	return (
		<>
			{only ? (
				<>
					<Fact
						lead
						value={only.seeding ? only.seeding.channels : only.ranked.length}
						label={`of ${countOf(Math.max(totals.channels[only.graphId]?.length ?? 0, only.ranked.length), "channel")} ${only.seeding ? "set: this run started its thread" : "changed"}`}
					/>
					{only.stepsRecorded && (
						<Fact value={steps} label={steps === 1 ? "step" : "steps"} />
					)}
				</>
			) : (
				<Fact
					lead
					value={totals.rows.toLocaleString("en-US")}
					label={`${totals.rows === 1 ? "channel" : "channels"} in ${countOf(totals.runs, "run")}`}
				/>
			)}
			{totals.mismatches > 0 && (
				<span className="fact warn">
					<button
						type="button"
						title="open the next one"
						data-testid="state-mismatches"
						onClick={toNext}
					>
						{countOf(totals.mismatches, "value")} of another type than declared
						{isReading && ": reading the earlier runs…"}
					</button>
				</span>
			)}
		</>
	);
}
