// The call labs, browsable again (prototype `CallLab`, `WhatIf`; node-replay#D8): a scratch pad, never part of an
// experiment. The labs listed; one lab with its recorded answer, each resend's tries as the CLI's `resend` lists them
// (T127), the questions asked of it with their answers, and each what-if edit as a diff against what it was made from.
// Read-only.
import {
	type CallDetail,
	type LabContext,
	type LabDetail,
	type LabList,
	type LabRound,
	type LabTry,
	labMatchLineOf,
	tryCostWordsOf,
} from "@graph-bench/contracts";
import { denseDollarsOf } from "../lib/amount-words";
import { callLabelOf } from "../lib/call-name";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { runPathOf } from "../lib/run-address";
import { useTopLineEnd } from "../lib/top-line-end";
import { UnderscoreBreaks } from "../lib/underscore-breaks";
import { useReadJson, useRetriedRead } from "../lib/use-read-json";
import { RequestContext } from "./lab-context";
import "./call-lab.css";
import { Loading } from "../lib/loading";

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
			title="never part of an experiment"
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
		/\S+ capture on and run again for an exact lab/g,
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
		<table className="lab-tbl lab-list" data-component="LabsList">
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
								<UnderscoreBreaks name={lab.name} />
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
		? `${runPathOf(lab.source.graphId, run)}/calls/${encodeURIComponent(call)}`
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
	// the lab's own variant first (no parent): a what-if's answer is never shown as the lab's (T127, V2-23)
	const answered = props.lab.rounds
		.filter((round) => round.kind === "try")
		.toSorted(
			(one, other) =>
				Number(isWhatIf(props.lab, one.variant)) -
				Number(isWhatIf(props.lab, other.variant)),
		)
		.flatMap((round) => round.tries)
		.find((each) => each.reply);
	const text = recorded || answered?.reply;
	// V5-m7: a lab with no recorded call (written new, from a request) recorded no answer: its first resend's is shown
	return (
		<section className="lab-sec">
			<h3>
				{path ? "Recorded answer" : "First answer"}
				{!recorded && answered ? (
					<span>{variantOf(answered)}'s first resend</span>
				) : null}
			</h3>
			{text ? (
				<pre className="lab-answer">{text}</pre>
			) : (
				<p className="faint lab-line">
					{path
						? "No answer recorded."
						: props.lab.rounds.length
							? "No answer yet."
							: "Not sent yet."}
				</p>
			)}
		</section>
	);
}

/** A variant made from another one: a what-if edit, not the lab's own context. */
const isWhatIf = (lab: LabDetail, variant: string) =>
	lab.variants.some((each) => each.name === variant && each.parent);

/** `v:<variant>` of a try's address (`v:<variant>/t:<n>`). */
const variantOf = (each: LabTry) => each.address.split("/")[0] ?? each.address;

/** A try's outcome as the CLI's `resend` says it: answered with its cost and time, or failed with the API's words. */
function tryWords(each: LabTry): string {
	const took =
		each.tookMs === undefined ? "" : `${(each.tookMs / 1000).toFixed(1)} s`;
	if (each.status === "sending") return "answering…";
	// V4-4: the cost in the CLI's words, a send billed but unanswered at its estimate, said so
	const cost = each.cost === null ? "" : tryCostWordsOf(each, dollars);
	if (each.status === "failed")
		return ["failed", each.error ?? "", cost, took].filter(Boolean).join(" · ");
	return ["answered", cost, took].filter(Boolean).join(" · ");
}

/** The files a variant's tries were sent without, read from its context (CLI: `sent without: <files>`). */
function SentWithout(props: { lab: string; variant: string }) {
	const path = `${labPathOf(props.lab)}/variants/${encodeURIComponent(props.variant)}/context`;
	const reading = useReadJson<LabContext>(path, path);
	const missing =
		reading && "value" in reading ? reading.value.missing : undefined;
	return missing?.length ? (
		<p className="faint lab-line">sent without: {missing.join(", ")}</p>
	) : null;
}

/** One resend: its variant and round, then each try, the way `gbench resend` lists them. */
function RoundTries(props: { lab: LabDetail; round: LabRound }) {
	const { round } = props;
	return (
		<div className="lab-round" data-testid="lab-round">
			<div className="lab-edit-h">
				<code>v:{round.variant}</code>
				<span className="faint">
					round {round.round} · {round.tries.length}{" "}
					{round.tries.length === 1 ? "sample" : "samples"}
					{round.cost !== null ? ` · ${dollars(round.cost)}` : ""}
				</span>
			</div>
			<table className="lab-tbl lab-tries">
				<tbody>
					{round.tries.map((each) => (
						<tr key={each.address}>
							<td>
								<code>t:{each.n}</code>
							</td>
							<td className={each.status === "failed" ? "lab-failed" : ""}>
								{tryWords(each)}
							</td>
							<td className="soft">{each.reply?.split("\n")[0] ?? ""}</td>
						</tr>
					))}
				</tbody>
			</table>
			<SentWithout lab={props.lab.name} variant={round.variant} />
		</div>
	);
}

/** Every resend's tries, oldest first (T127, V2-5): what the CLI's `resend` listed, failures and their why included. */
function Resends(props: { lab: LabDetail }) {
	const rounds = props.lab.rounds.filter((round) => round.kind === "try");
	return (
		<section className="lab-sec" data-component="LabRounds">
			<h3>
				Resends{" "}
				<span>
					{rounds.length} {rounds.length === 1 ? "round" : "rounds"}
				</span>
			</h3>
			{rounds.length ? (
				rounds.map((round) => (
					<RoundTries
						key={`${round.variant}-${round.round}`}
						lab={props.lab}
						round={round}
					/>
				))
			) : (
				<p className="faint lab-line">Not resent yet.</p>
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
			<p className="faint lab-line" data-testid="lab-match">
				{labMatchLineOf(lab)}
			</p>
			<RecordedAnswer lab={lab} />
			<Resends lab={lab} />
			<AskWhy lab={lab} />
			<WhatIf lab={lab} />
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

/** One lab's read, once the list says it is there; `missing` for one it does not hold, never read for a 404 (T127,
 * V2-24); undefined until the list is read. */
export function labReadOf(
	name: string,
	list: LabList | undefined,
): string | "missing" | undefined {
	if (!list) return undefined;
	return list.labs.some((lab) => lab.name === name)
		? labPathOf(name)
		: "missing";
}

/** The labs listed, or one lab; read at each live seq, a send in a batch shows up as it lands. */
export function CallLabScreen(props: {
	name?: string;
	liveSeq: number;
	onLab: (name: string) => void;
	onList: () => void;
}) {
	const topLineEnd = useTopLineEnd();
	const list = useRetriedRead<LabList>("/api/labs", props.liveSeq);
	const listed =
		list.reading && "value" in list.reading ? list.reading.value : undefined;
	const oneRead = props.name ? labReadOf(props.name, listed) : undefined;
	const one = useRetriedRead<LabDetail>(
		oneRead === "missing" ? undefined : oneRead,
		props.liveSeq,
	);
	const { reading, retry } = props.name ? one : list;
	const isMissing = props.name !== undefined && oneRead === "missing";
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
				{topLineEnd}
			</nav>
			{isMissing ? (
				<LabMissing name={props.name ?? ""} />
			) : !reading ? (
				<Loading what="reading the call…" />
			) : "problem" in reading && props.name && isNotThere(reading.problem) ? (
				<LabMissing name={props.name} />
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
