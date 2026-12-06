// The Client tool (one-design US2, prototype `client-tool`): the run seen from the user's or UI's side, what came in
// (IN), the custom stream events the graph sent out (OUT, in order) and the final output, with one filter over kinds,
// rows and payloads, and each `change` linked to the state write it announces.
import type { RunDetail } from "@graph-bench/contracts";
import { Fragment, useEffect, useMemo, useState } from "react";
import { DevTool } from "../lib/dev-tool";
import { KindChips } from "../lib/kind-chips";
import {
	type ClientListRow,
	eventCountOf,
	isShown,
	kindCountsOf,
	listsOf,
} from "./client-list-model";
import { ClientRow, ClientRowBody, type StateWriteLink } from "./client-row";
import { useClientReading } from "./use-client-reading";
import "./client-tool.css";

const LIST_HEAD = [
	"",
	"#",
	"time",
	"node@step",
	"kind",
	"summary",
	"state",
	"",
];

function ListHead() {
	return (
		<div className="dt-head">
			{LIST_HEAD.map((name, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a fixed header
				<span key={at}>{name}</span>
			))}
		</div>
	);
}

export function ClientTool(props: {
	run: RunDetail;
	liveSeq: number;
	/** Opens State at the state write a `change` row names (one-design D4). */
	onOpenStateWrite: (link: StateWriteLink) => void;
	/** The out row to open and focus on arriving, when the person comes back from State to the row they left. */
	focusRow?: number;
}) {
	const { run } = props;
	const read = useClientReading(run.graphId, run.name, props.liveSeq);
	const [kinds, setKinds] = useState<ReadonlySet<string>>(new Set());
	const [mismatchOnly, setMismatchOnly] = useState(false);
	const [opened, setOpened] = useState<ReadonlySet<string>>(
		() =>
			new Set(props.focusRow === undefined ? [] : [`out-${props.focusRow}`]),
	);
	const cli = `gbench show ${run.graphId}/${run.name} --client`;
	const lists = useMemo(
		() =>
			read.reading === "done"
				? listsOf(read.value, { graphId: run.graphId, name: run.name })
				: undefined,
		[read, run.graphId, run.name],
	);
	const arrived = lists !== undefined;
	// Back from State: the row the person left takes the focus, once the reading is here.
	useEffect(() => {
		if (props.focusRow === undefined || !arrived) return;
		document.getElementById(`client-out-${props.focusRow}`)?.focus();
	}, [props.focusRow, arrived]);

	const toggle = (row: ClientListRow) =>
		setOpened((held) => {
			const next = new Set(held);
			if (!next.delete(row.id)) next.add(row.id);
			return next;
		});
	const header = {
		title: "Client",
		sub: "input · custom stream events · output",
		cli,
	};
	if (!lists)
		return (
			<div className="client-tool" data-component="client-tool">
				<DevTool
					name="client"
					header={header}
					context={`${run.graphId}/${run.name}/client`}
					placeholder="filter rows and payloads"
				>
					{() => (
						<div className="dt-none" data-testid="client-reading">
							{read.reading === "failed"
								? `the client side could not be read (${read.problem})`
								: "reading the run's client side…"}
						</div>
					)}
				</DevTool>
			</div>
		);
	const mismatches = lists.out.filter(
		(row) => row.mismatch !== undefined,
	).length;
	const changes = lists.out.filter((row) => row.kind === "change");
	const writtenChanges = changes.filter((row) => row.match !== null).length;
	const events = eventCountOf(lists.out);
	const rowOf = (row: ClientListRow) => (
		<Fragment key={row.id}>
			<ClientRow
				row={row}
				startedAt={run.startedAt}
				open={opened.has(row.id)}
				onToggle={() => toggle(row)}
				onOpenState={props.onOpenStateWrite}
			/>
			{opened.has(row.id) && (
				<ClientRowBody row={row} onOpenState={props.onOpenStateWrite} />
			)}
		</Fragment>
	);
	return (
		<div className="client-tool" data-component="client-tool">
			<DevTool
				name="client"
				header={header}
				context={`${run.graphId}/${run.name}/client · ${lists.out.length} rows · ${events} events`}
				placeholder="filter rows and payloads"
				extra={
					<KindChips
						kinds={kindCountsOf(lists.out)}
						pressed={kinds}
						onToggle={(kind) =>
							setKinds((held) => {
								const next = new Set(held);
								if (!next.delete(kind)) next.add(kind);
								return next;
							})
						}
						mismatch={
							mismatches > 0
								? {
										count: mismatches,
										pressed: mismatchOnly,
										onToggle: () => setMismatchOnly((held) => !held),
									}
								: undefined
						}
					/>
				}
			>
				{(query) => {
					const filter = { kinds, mismatchOnly, query };
					const shownIn = lists.in.filter((row) => isShown(row, filter));
					const shownOut = lists.out.filter((row) => isShown(row, filter));
					const shownOutput =
						lists.output && isShown(lists.output, filter) ? [lists.output] : [];
					const nothing =
						query.trim() !== "" &&
						shownIn.length + shownOut.length + shownOutput.length === 0;
					return (
						<div className="dt-pane client-lists">
							<div className="dt-section">
								IN{" "}
								<span className="f">
									user/UI → graph · the run's input, as the records hold it
								</span>
							</div>
							{lists.in.length === 0 ? (
								<div className="dt-none" data-testid="client-no-input">
									the records hold no input for this run
								</div>
							) : (
								shownIn.length > 0 && (
									<>
										<ListHead />
										<div className="dt-list" data-component="client-in">
											{shownIn.map(rowOf)}
										</div>
									</>
								)
							)}
							<div className="dt-section">
								OUT{" "}
								<span className="f" data-testid="client-count">
									graph → user/UI · custom stream events, in order · text
									fragments of one node and step joined · {shownOut.length} of{" "}
									{lists.out.length}
								</span>
							</div>
							{lists.out.length === 0 ? (
								<div className="dt-none" data-testid="client-no-events">
									this run sent no custom stream event
								</div>
							) : (
								shownOut.length > 0 && (
									<>
										<ListHead />
										<div className="dt-list" data-component="client-out">
											{shownOut.map(rowOf)}
										</div>
									</>
								)
							)}
							{nothing && (
								<div className="dt-none" data-testid="client-no-match">
									no row matches “<b>{query}</b>”
								</div>
							)}
							<div className="dt-foot" data-testid="client-foot">
								{events} events in {lists.out.length} rows · {changes.length}{" "}
								change events: {writtenChanges} with a state write ·{" "}
								{mismatches > 0 ? (
									<span className="client-mismatch">
										⚠ {mismatches} mismatch
									</span>
								) : (
									"no mismatch"
								)}
							</div>
							{shownOutput.length > 0 && (
								<>
									<div className="dt-section">
										OUT{" "}
										<span className="f">
											the run's final output · the graph's output schema
										</span>
									</div>
									<ListHead />
									<div className="dt-list" data-component="client-output">
										{shownOutput.map(rowOf)}
									</div>
								</>
							)}
						</div>
					);
				}}
			</DevTool>
		</div>
	);
}
