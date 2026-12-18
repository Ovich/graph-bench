// The call labs, browsable again (prototype `CallLab`, `WhatIf`; node-replay#D8): a scratch pad, never part of an
// experiment or a keep. The labs listed; one lab with its recorded answer, the questions asked of it with their answers,
// and each what-if edit as a diff against what it was made from. Read-only.
import type { CallDetail, LabDetail, LabList } from "@graph-bench/contracts";
import { denseDollarsOf } from "../lib/amount-words";
import { callLabelOf } from "../lib/call-name";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { useReadJson, useRetriedRead } from "../lib/use-read-json";
import { RequestContext } from "./lab-context";
import "./call-lab.css";

const labPathOf = (name: string) => `/api/labs/${encodeURIComponent(name)}`;

/** Dollars by the page's rule for a dense place. */
const dollars = (value: number | null | undefined) =>
	value === null || value === undefined ? "" : denseDollarsOf(value).shown;
const day = (iso: string) =>
	new Date(iso).toLocaleString("en-GB", {
		dateStyle: "medium",
		timeStyle: "short",
	});

function ScratchTag() {
	return (
		<span
			// tone-wait, never .wait: graph-tool.css's .wait draws a left border (GP1 GUI-17)
			className="lab-tag tone-wait"
			title="never part of an experiment or a keep"
		>
			scratch
		</span>
	);
}

/** Where the lab came from, in a few words. */
function sourceWords(lab: LabList["labs"][number]): string {
	const { source } = lab;
	if (source.from === "call")
		return `${source.graphId} · ${callLabelOf(source) ?? source.node}`;
	if (source.from === "variant") return `from v:${source.variant}`;
	return source.from;
}

/** The note in the page's words: the CLI's command to capture again is said, not printed (no commands on the page). */
const pageNoteOf = (note: string) =>
	note.replace(
		/gbench capture on and run again for an exact lab/g,
		"capture was off: the exact request was not recorded",
	);

export function LabsList(props: {
	labs: LabList["labs"];
	onLab: (name: string) => void;
}) {
	if (!props.labs.length)
		return (
			<div className="lab-empty" data-testid="labs-empty">
				<b>No call lab yet</b>
				<span className="faint">
					the agent makes one from a recorded model call
				</span>
			</div>
		);
	return (
		<table className="lab-tbl" data-component="LabsList">
			<thead>
				<tr>
					<th>Lab</th>
					<th>From</th>
					<th className="num">Variants</th>
					<th className="num">Rounds</th>
					<th className="num">Spent</th>
					<th>Made</th>
				</tr>
			</thead>
			<tbody>
				{props.labs.map((lab) => (
					<tr key={lab.name} className="row">
						<td>
							<button
								type="button"
								className="lab-link"
								onClick={() => props.onLab(lab.name)}
							>
								{lab.name}
							</button>
						</td>
						<td className="faint">{sourceWords(lab)}</td>
						<td className="num">{lab.variantCount}</td>
						<td className="num">{lab.roundCount}</td>
						<td className="num">{dollars(lab.spent)}</td>
						<td className="faint">{day(lab.created)}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** The recorded call's address read: `<graph>/<run>/<call>`. */
function recordedCallPathOf(lab: LabDetail): string | undefined {
	if (lab.source.from !== "call") return undefined;
	const [call, run] = lab.source.address.split("/").reverse();
	return call && run
		? `/api/runs/${encodeURIComponent(lab.source.graphId)}/${encodeURIComponent(run)}/calls/${encodeURIComponent(call)}`
		: undefined;
}

function RecordedAnswer(props: { lab: LabDetail }) {
	const path = recordedCallPathOf(props.lab);
	const reading = useReadJson<CallDetail>(path, path ?? "");
	const recorded =
		reading && "value" in reading
			? reading.value.response
					.filter((block) => block.type === "text")
					.map((block) => block.text)
					.join("\n")
			: undefined;
	const firstTry = props.lab.rounds
		.flatMap((round) => (round.kind === "try" ? round.tries : []))
		.find((each) => each.reply);
	const text = recorded || firstTry?.reply;
	return (
		<section className="lab-sec">
			<h3>
				Recorded answer
				{!recorded && firstTry ? <span>the first resend's</span> : null}
			</h3>
			{text ? (
				<pre className="lab-answer">{text}</pre>
			) : (
				<p className="faint lab-line">No answer recorded.</p>
			)}
		</section>
	);
}

function AskWhy(props: { lab: LabDetail }) {
	const asks = props.lab.rounds.flatMap((round) =>
		round.kind === "ask" ? round.tries : [],
	);
	return (
		<section className="lab-sec" data-component="AskWhy">
			<h3>
				Ask why{" "}
				<span>
					{asks.length} {asks.length === 1 ? "question" : "questions"}
				</span>
			</h3>
			{asks.length ? (
				<div className="convo">
					{asks.map((each) => (
						<div key={each.address} className="convo-turn">
							<div className="msg you">
								<b>asked</b>
								{each.question}
							</div>
							<div className="msg">
								<b>
									answer {each.cost !== null ? `· ${dollars(each.cost)}` : ""}
								</b>
								{each.reply ?? each.error ?? each.status}
							</div>
						</div>
					))}
				</div>
			) : (
				<p className="faint lab-line">No question asked of this answer yet.</p>
			)}
		</section>
	);
}

function WhatIf(props: { lab: LabDetail }) {
	const edits = props.lab.variants.filter((each) => each.parent);
	return (
		<section className="lab-sec" data-component="WhatIf">
			<h3>
				What-if{" "}
				<span>
					{edits.length} {edits.length === 1 ? "edit" : "edits"}
				</span>
			</h3>
			{edits.length ? (
				edits.map((variant) => (
					<div key={variant.name} className="lab-edit">
						<div className="lab-edit-h">
							<code>{variant.address}</code>
							<span className="faint">from v:{variant.parent}</span>
							{variant.why && <span className="soft">{variant.why}</span>}
						</div>
						<RequestContext
							name="diff"
							cases={[
								{
									name: variant.name,
									lab: props.lab.name,
									variant: variant.name,
									sides: [{ words: `against v:${variant.parent}` }],
								},
							]}
						/>
					</div>
				))
			) : (
				<p className="faint lab-line">No edit yet.</p>
			)}
		</section>
	);
}

export function LabView(props: { lab: LabDetail }) {
	const { lab } = props;
	return (
		<div className="lab-pg" data-component="CallLab">
			<div className="lab-h">
				<b>{lab.name}</b>
				<span className="soft">
					{[sourceWords(lab), lab.model, dollars(lab.spent)]
						.filter(Boolean)
						.join(" · ")}
				</span>
				<ScratchTag />
			</div>
			{lab.note && <p className="faint lab-line">{pageNoteOf(lab.note)}</p>}
			<RecordedAnswer lab={lab} />
			<AskWhy lab={lab} />
			<WhatIf lab={lab} />
		</div>
	);
}

/** The labs listed, or one lab; read at each live seq, a send in a batch shows up as it lands. */
export function CallLabScreen(props: {
	name?: string;
	liveSeq: number;
	onLab: (name: string) => void;
	onList: () => void;
}) {
	const list = useRetriedRead<LabList>(
		props.name ? undefined : "/api/labs",
		props.liveSeq,
	);
	const one = useRetriedRead<LabDetail>(
		props.name ? labPathOf(props.name) : undefined,
		props.liveSeq,
	);
	const { reading, retry } = props.name ? one : list;
	return (
		<div className="lab-screen" data-testid="call-lab-screen">
			<nav className="lab-crumbs">
				<button type="button" className="lab-link" onClick={props.onList}>
					Call labs
				</button>
				{props.name && (
					<>
						<span className="faint">›</span>
						<code>{props.name}</code>
					</>
				)}
			</nav>
			{!reading ? (
				<div className="lab-empty faint">Reading…</div>
			) : "problem" in reading && props.name && isNotThere(reading.problem) ? (
				<div className="lab-empty" data-testid="lab-missing">
					<b>No lab {props.name}</b>
					<span className="faint">
						Pick one from the call labs, or ask your agent to make one from a
						recorded call.
					</span>
				</div>
			) : "problem" in reading ? (
				<ReadProblem
					testId="lab-problem"
					what={props.name ? `Lab ${props.name}` : "The call labs"}
					problem={reading.problem}
					onRetry={retry}
				/>
			) : props.name ? (
				<LabView lab={reading.value as LabDetail} />
			) : (
				<div className="lab-pg">
					<LabsList
						labs={(reading.value as LabList).labs}
						onLab={props.onLab}
					/>
				</div>
			)}
		</div>
	);
}
