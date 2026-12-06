// The Experiments screen's labs (call-labs#D26, prototype v17 minus its experiment parts): the picker, the lab's head,
// the rounds timeline and a round's panel. Read-only: the page never sends (PD12).
import {
	type ExperimentSummary,
	type LabDetail,
	type LabList,
	type LabRound,
	type LabSummary,
	matchWordsOf,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { dollarsOf } from "../lib/amount-words";
import { useReadJson } from "../lib/use-read-json";
import { CallOfLab } from "./call-of-lab";
import { labFidelityOf } from "./lab-fidelity";
import { RoundPanel } from "./round-panel";
import { RoundsTimeline } from "./rounds-timeline";
import "./labs-screen.css";

export interface LabsScreenProps {
	/** The lab shown; none picked shows the newest. */
	labName?: string;
	liveSeq: number;
	/** Following opens the newest round (PD §3.7). */
	following: boolean;
	/** The round opened; none: the newest. */
	round?: Pick<LabRound, "variant" | "round">;
	onRound: (round: Pick<LabRound, "variant" | "round">) => void;
	onPickLab: (name: string) => void;
	/** Opens the lab's call in its graph's Calls, `<graph>/<run>/<0001>`. */
	onOpenCall: (address: string) => void;
	/** The Experiments screen's picker (experiments#D35 (6)), in place of the labs' own. */
	picker?: ReactNode;
	/** The project's open experiment, if any: the head's words and the empty panel follow it (experience-fixes#D16, v2-X8). */
	openExperiment?: ExperimentSummary;
}

/** The project's labs, newest first, re-read at each live seq: the sidebar's count and the picker. */
export function useLabList(liveSeq: number): LabSummary[] {
	const reading = useReadJson<LabList>("/api/labs", liveSeq);
	return reading && "value" in reading ? reading.value.labs : [];
}

/** One lab, re-read at each live seq; none read without a name. */
export function useLabDetail(name: string | undefined, liveSeq: number) {
	return useReadJson<LabDetail>(
		name ? `/api/labs/${encodeURIComponent(name)}` : undefined,
		liveSeq,
	);
}

export function LabsScreen(props: LabsScreenProps) {
	const labs = useLabList(props.liveSeq);
	const name = props.labName || labs[0]?.name;
	const reading = useLabDetail(name, props.liveSeq);
	if (labs.length === 0 && !props.labName)
		return (
			<div className="empty" data-testid="labs-empty">
				No lab yet. The agent opens one:{" "}
				<span className="m mono">
					gbench lab &lt;call&gt; --as &lt;name&gt;
				</span>
			</div>
		);
	if (!reading)
		return (
			<div className="f labs-reading" data-testid="lab-reading">
				reading the lab…
			</div>
		);
	if ("problem" in reading)
		return (
			<div className="f labs-reading" data-testid="lab-read-failed">
				the lab {name} could not be read ({reading.problem}); trying again
			</div>
		);
	const lab = reading.value;
	const newest = lab.rounds[lab.rounds.length - 1];
	const opened =
		(!props.following &&
			lab.rounds.find(
				(round) =>
					round.variant === props.round?.variant &&
					round.round === props.round.round,
			)) ||
		newest;
	return (
		<div className="labs" data-testid="labs-screen">
			<LabHead
				lab={lab}
				labs={labs}
				onPickLab={props.onPickLab}
				onOpenCall={props.onOpenCall}
				picker={props.picker}
				openExperiment={props.openExperiment}
			/>
			<div className="labcols">
				<RoundsTimeline
					lab={lab}
					opened={opened}
					onOpen={(round) =>
						props.onRound({ variant: round.variant, round: round.round })
					}
					onOpenCall={props.onOpenCall}
				/>
				{opened ? (
					<RoundPanel
						lab={lab}
						round={opened}
						liveSeq={props.liveSeq}
						onOpenCall={props.onOpenCall}
					/>
				) : (
					<NoRoundYet lab={lab} openExperiment={props.openExperiment} />
				)}
			</div>
		</div>
	);
}

function LabHead(props: {
	lab: LabDetail;
	labs: LabSummary[];
	onPickLab: (name: string) => void;
	onOpenCall: (address: string) => void;
	picker?: ReactNode;
	openExperiment?: ExperimentSummary;
}) {
	const { lab } = props;
	return (
		<div className="labhead" data-testid="lab-head">
			{props.picker ?? (
				<LabPicker
					name={lab.name}
					labs={props.labs}
					onPickLab={props.onPickLab}
				/>
			)}
			<CallOfLab
				source={lab.source}
				onOpenCall={props.onOpenCall}
				className="labcall"
			/>
			<span className="labfid" data-testid="lab-fidelity">
				{labFidelityOf(lab)}
			</span>
			<span
				className={`labmatch ${lab.match?.verdict === "differs" ? "differs" : ""}`}
				data-testid="lab-match"
			>
				{lab.match ? matchWordsOf(lab.match) : "not sent yet"}
			</span>
			<span className="grow" />
			{/* Sprint 5's lab budget is gone: an experiment's mandate holds the budget (experiments#D12). */}
			<span className="labbud" data-testid="lab-standing">
				{labStandingWordsOf(lab, props.openExperiment)} · spent{" "}
				<span data-testid="lab-spent">{dollarsOf(lab.spent)}</span>
			</span>
			{lab.note && (
				<div className="labnote" data-testid="lab-approximate">
					{lab.note}
				</div>
			)}
			{lab.error && (
				<div className="labfailed" data-testid="lab-failed">
					the call failed: {lab.error}; no baseline until a send succeeds
				</div>
			)}
		</div>
	);
}

/** v17 `ExperimentPicker`: the lab's name is the picker, one title with its ▾ (D26); the project's labs drop below it. */
function LabPicker(props: {
	name: string;
	labs: LabSummary[];
	onPickLab: (name: string) => void;
}) {
	const [open, setOpen] = useState(false);
	return (
		<span className="labpick">
			<button
				type="button"
				className="labname"
				aria-haspopup="true"
				aria-expanded={open}
				title={`the project's labs: ${props.labs.length}`}
				data-testid="lab-name"
				onClick={() => setOpen((was) => !was)}
				onKeyDown={(event) => {
					if (event.key === "Escape") setOpen(false);
				}}
			>
				{props.name}
			</button>
			{open && (
				<div className="labmenu" data-testid="lab-picker">
					{props.labs.map((each) => (
						<button
							type="button"
							key={each.name}
							className={each.name === props.name ? "labopt on" : "labopt"}
							aria-pressed={each.name === props.name}
							onClick={() => {
								setOpen(false);
								props.onPickLab(each.name);
							}}
						>
							{each.name}
						</button>
					))}
				</div>
			)}
		</span>
	);
}

/** What the lab may send now, said per case: refused (no baseline), under the open experiment, its budget reached, or its free tries (v2-X8). */
function labStandingWordsOf(
	lab: LabDetail,
	openExperiment: ExperimentSummary | undefined,
): string {
	if (openExperiment?.state === "budget reached")
		return `${openExperiment.id}'s budget reached: the agent ends it (gbench experiment --end); a larger budget is a new experiment`;
	if (openExperiment?.state === "proposed")
		return `${openExperiment.id} proposed: sends wait for the person's yes`;
	if (openExperiment)
		return `${openExperiment.id} open: the lab's sends go under it`;
	if (lab.error) return "refused: no baseline, sends wait for an experiment";
	return "no experiment: the baseline's 3 free tries and asks";
}

function NoRoundYet(props: {
	lab: LabDetail;
	openExperiment?: ExperimentSummary;
}) {
	return (
		<div className="empty" data-testid="lab-no-round">
			{props.openExperiment?.state === "budget reached" ? (
				<>
					No round yet. The open experiment's budget is reached: the agent ends
					it, <span className="m mono">gbench experiment --end</span>, and a
					larger budget is a new experiment.
				</>
			) : props.lab.source.from === "new" ? (
				<>
					No round yet. The agent writes{" "}
					<span className="m mono">messages[0].content[0].user.md</span>, then
					an experiment the person agreed sends it (a new lab has no free
					tries): <span className="m mono">gbench experiment --help</span>
				</>
			) : props.lab.error ? (
				<>
					No round yet. This call failed, so the lab has no baseline and no free
					tries: the agent changes its files, then sends them under an
					experiment: <span className="m mono">gbench experiment --help</span>
				</>
			) : (
				<>
					No round yet. The agent sends the lab:{" "}
					<span className="m mono">gbench resend {props.lab.name}</span>
				</>
			)}
		</div>
	);
}
