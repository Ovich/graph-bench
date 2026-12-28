// The labs, one group a day by when each was last used, the most recent first (the bench's order). A row opens its lab.
import type { LabRow } from "@graph-bench/contracts";
import { dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { localTimeOf, wholeMomentOf } from "../lib/local-time";

const WEEKDAY = new Intl.DateTimeFormat("en-GB", {
	weekday: "long",
	day: "numeric",
	month: "long",
});

/** The day a lab was last used, as its group's name. */
export function dayOf(iso: string, now = new Date()): string {
	const at = new Date(iso);
	if (at.toDateString() === now.toDateString()) return "Today";
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	return at.toDateString() === yesterday.toDateString()
		? "Yesterday"
		: WEEKDAY.format(at);
}

const COLUMNS: GridColumn<LabRow>[] = [
	{
		key: "name",
		head: "Lab",
		isKey: true,
		least: 160,
		cell: (lab) => lab.name,
	},
	{
		key: "call",
		head: "Call",
		least: 120,
		cell: (lab) => <code>{lab.calls.join(", ")}</code>,
	},
	{
		key: "from",
		head: "From",
		least: 120,
		cell: (lab) => <code>{lab.from}</code>,
	},
	{ key: "runs", head: "Runs", holds: "num", cell: (lab) => lab.runs || "" },
	{
		key: "spent",
		head: "Spent",
		holds: "num",
		cell: (lab) => (lab.spent ? dollarsOf(lab.spent) : ""),
	},
	{
		key: "used",
		head: "Last used",
		holds: "num",
		cell: (lab) => (
			<span title={wholeMomentOf(lab.lastUsed)}>
				{localTimeOf(lab.lastUsed, "minutes")}
			</span>
		),
	},
];

export function LabsList(props: {
	labs: LabRow[];
	onOpen: (name: string) => void;
}) {
	if (!props.labs.length)
		return (
			<div
				className="lab-empty"
				data-component="LabsEmpty"
				data-testid="labs-empty"
			>
				<b>No call lab yet</b>
				<span className="faint">
					the agent makes one from a recorded model call
				</span>
			</div>
		);
	const days = [...new Set(props.labs.map((lab) => dayOf(lab.lastUsed)))];
	return (
		<DataGrid
			component="LabsList"
			label="the call labs, by day"
			columns={COLUMNS}
			keyOf={(lab) => lab.name}
			groups={days.map((day) => ({
				name: <b className="clab-day">{day}</b>,
				rows: props.labs.filter((lab) => dayOf(lab.lastUsed) === day),
			}))}
			rowOf={(lab) => ({
				testId: `lab-row-${lab.name}`,
				onOpen: () => props.onOpen(lab.name),
			})}
		/>
	);
}
