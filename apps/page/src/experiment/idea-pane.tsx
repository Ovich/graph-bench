// An idea opened: what the agent said of it and what it waits for, what it changed in the prompt, then each recorded
// call it was tried on, one under the other, its replies beside the original context's. The original context opens the same
// way, its calls folded to their figures. Nothing here moves to another idea: the table does. What it does choose is
// which replies come first: the newest, the ones that did not pass a check, the tries that got none.
import type {
	ExperimentDetail,
	ExperimentIdea,
	ExperimentRound,
	LabDetail,
	LabTry,
} from "@graph-bench/contracts";
import { useState } from "react";
import { asRead, MarkedText, RoundContext, TextDiff } from "../lab";
import { countOf, dollarsOf, tokensOf } from "../lib/amount-words";
import { clockWords } from "../lib/clock";
import { localTimeOf } from "../lib/local-time";
import { useReadJson } from "../lib/use-read-json";
import { useChanges, type VariantChange } from "./changes";
import { PROPOSAL_WORDS } from "./experiment-words";
import {
	AnsweredAsks,
	JudgedMark,
	StandingChip,
	sentenceOf,
} from "./idea-parts";
import {
	areOneWord,
	type CallLane,
	type IdeaRow,
	lengthsAgainstOriginal,
	lostOf,
	medianOf,
	type RepliesFirst,
	tallyOf,
	tokensOutOf,
	triesOf,
} from "./idea-rows";
import { useRoundsVersions } from "./labs";
import { CheckFigures, markWords, ratioWords } from "./marks";

export function IdeaPane(props: {
	experiment: ExperimentDetail;
	row: IdeaRow;
	checks: string[];
	find: string;
	first: RepliesFirst;
	onFirst: (first: RepliesFirst) => void;
	onOpenCall: (address: string) => void;
}) {
	const { row, experiment } = props;
	const { idea } = row;
	const spoken = idea ?? row.verdict;
	// what the agent looked at first, as it looked at it; whole is one press away
	const reads = [
		...new Set(
			experiment.reads
				.filter((read) => row.variants.includes(read.variant))
				.flatMap((read) => read.paths),
		),
	];
	const [whole, setWhole] = useState(false);
	const versions = useRoundsVersions(experiment.calls);
	// the records say by themselves that each call got the same edit: one is then read for all
	const edits = new Set(row.lanes.map((lane) => lane.own[0]?.edit));
	const oneEdit = edits.size === 1 && !edits.has(undefined);
	const read = useChanges(
		idea ? (oneEdit ? row.lanes.slice(0, 1) : row.lanes) : [],
	);
	const changes = row.lanes.map((lane) => read.get(lane.variant));
	const alike =
		changes[0] !== undefined &&
		(oneEdit || changes.every((change) => change?.key === changes[0]?.key));
	const one = alike ? changes[0] : undefined;
	return (
		<div
			className="ideapane"
			data-testid="opened-idea"
			data-component="experiment-idea"
		>
			{spoken && <Decision idea={spoken} />}
			{idea && one && (
				<section className="changed" data-component="experiment-change">
					<h4>
						Changed against{" "}
						{one.parentIsOriginal ? "the original context" : `v:${one.parent}`}
						{row.lanes.length > 1 && <small>the same on each call</small>}
					</h4>
					<Change change={one} />
				</section>
			)}
			{!idea && (
				<p className="f">
					The prompt as it was recorded, sent again without a change. Each idea
					is compared with it on the idea's own calls.
				</p>
			)}
			{reads.length > 0 && (
				<fieldset className="first" data-component="reply-mode">
					<legend>Replies:</legend>
					<button
						type="button"
						className="dt-chip"
						aria-pressed={!whole}
						data-testid="reply-as-read"
						title={`what the agent read of them: ${reads.join(", ")}`}
						onClick={() => setWhole(false)}
					>
						as read
					</button>
					<button
						type="button"
						className="dt-chip"
						aria-pressed={whole}
						data-testid="reply-whole"
						onClick={() => setWhole(true)}
					>
						whole
					</button>
					{!whole && <span className="f">{reads.join(", ")}</span>}
				</fieldset>
			)}
			<FirstChoice
				row={row}
				checks={props.checks}
				first={props.first}
				onFirst={props.onFirst}
			/>
			{row.lanes.map((lane, index) => (
				<CallSection
					key={lane.variant}
					lane={lane}
					idea={idea}
					checks={props.checks}
					change={alike ? undefined : changes[index]}
					open={
						row.lanes.length <= 3 ||
						(props.first.kind !== "newest" &&
							countFirst(lane.own, props.first) > 0)
					}
					first={props.first}
					find={props.find}
					reads={whole ? [] : reads}
					version={versions.get(lane.lab) ?? ""}
					onOpenCall={props.onOpenCall}
				/>
			))}
			{idea && <Peers experiment={experiment} idea={idea} />}
		</div>
	);
}

// ── which replies come first ─────────────────────────────────────────────

const isFirst = (each: LabTry, first: RepliesFirst): boolean => {
	switch (first.kind) {
		case "newest":
			return true;
		case "lost":
			return each.status === "failed";
		case "check":
			return (
				each.grades?.some(
					(grade) => (grade.check ?? "passed") === first.check && !grade.pass,
				) ?? false
			);
	}
};
/** How many tries of these rounds are asked for first. */
const countFirst = (rounds: ExperimentRound[], first: RepliesFirst): number =>
	first.kind === "check"
		? rounds
				.flatMap((round) => round.notPassed ?? [])
				.filter(([check]) => check === first.check)
				.reduce((sum, [, n]) => sum + n, 0)
		: lostOf(rounds);

/** The replies asked for, then the rest, each newest first. */
const inOrder = (tries: LabTry[], first: RepliesFirst): LabTry[] =>
	[...tries].sort(
		(a, b) =>
			Number(isFirst(b, first)) - Number(isFirst(a, first)) || b.n - a.n,
	);

function FirstChoice(props: {
	row: IdeaRow;
	checks: string[];
	first: RepliesFirst;
	onFirst: (first: RepliesFirst) => void;
}) {
	const { row, first } = props;
	const choices: [RepliesFirst, string][] = [
		[{ kind: "newest" }, "newest"],
		...props.checks.flatMap((check): [RepliesFirst, string][] => {
			const n = countFirst(row.rounds, { kind: "check", check });
			return n ? [[{ kind: "check", check }, `${n} not ${check}`]] : [];
		}),
		...(row.lost
			? [[{ kind: "lost" }, `${row.lost} no reply`] as [RepliesFirst, string]]
			: []),
	];
	if (choices.length < 2) return null;
	return (
		<fieldset className="first" data-component="replies-first">
			<legend>Replies first:</legend>
			{choices.map(([choice, words]) => (
				<button
					type="button"
					key={words}
					className="dt-chip"
					aria-pressed={JSON.stringify(choice) === JSON.stringify(first)}
					onClick={() => props.onFirst(choice)}
				>
					{words}
				</button>
			))}
		</fieldset>
	);
}

// ── what the agent said ──────────────────────────────────────────────────

const WAITS = {
	ask: "The agent asks you this, and stops until you answer it in the chat.",
	proposal: "Your word decides, in the chat with the agent.",
	confirm: "Kept once you say yes, in the chat; the agent goes on meanwhile.",
};

function Decision(props: { idea: ExperimentIdea }) {
	const { idea } = props;
	const waits =
		idea.standing === "your call"
			? WAITS[idea.proposed ? "proposal" : "ask"]
			: idea.standing === "to confirm"
				? WAITS.confirm
				: undefined;
	if (!idea.standing && !idea.found && !idea.asked) return null;
	return (
		<section
			className={waits ? "decision waits" : "decision"}
			data-testid="idea-decision"
			data-component="experiment-decision"
		>
			<p>
				<StandingChip idea={idea} />
				{idea.proposed && (
					<b>
						{idea.standing === "your call"
							? "The agent proposes"
							: "The agent proposed"}{" "}
						{PROPOSAL_WORDS[idea.proposed]}.
					</b>
				)}{" "}
				{idea.found && sentenceOf(idea.found)}
				{idea.nextMove && ` Then: ${sentenceOf(idea.nextMove)}`}
				<JudgedMark idea={idea} />
			</p>
			{idea.words && (
				<p>
					You, {localTimeOf(idea.words.at, "minutes")}: “{idea.words.words}”
				</p>
			)}
			{waits && <p>{waits}</p>}
			<AnsweredAsks idea={idea} />
		</section>
	);
}

function Change(props: { change: VariantChange }) {
	const { blocks, context } = props.change;
	const parameters = context.parameterChanges ?? [];
	return (
		<div className="change rpane">
			{blocks.map((block) => (
				<div key={block.address}>
					<code className="f">{block.address}</code>
					<TextDiff block={block} changesOnly />
				</div>
			))}
			{parameters.map((each) => (
				<p key={each.key}>
					<code>{each.key}</code>{" "}
					{"before" in each && <del>{JSON.stringify(each.before)}</del>}{" "}
					{"after" in each ? JSON.stringify(each.after) : "removed"}
				</p>
			))}
			{blocks.length === 0 && parameters.length === 0 && (
				<p className="f">Nothing changed in the request.</p>
			)}
		</div>
	);
}

// ── one recorded call ────────────────────────────────────────────────────

function CallSection(props: {
	lane: CallLane;
	idea?: ExperimentIdea;
	checks: string[];
	change?: VariantChange;
	open: boolean;
	first: RepliesFirst;
	find: string;
	/** The paths to show of each reply; none, the whole. */
	reads: string[];
	/** The lab's rounds as they stand: its context is read again when they change. */
	version: string;
	onOpenCall: (address: string) => void;
}) {
	const { lane, idea } = props;
	const [chosen, setChosen] = useState<boolean>();
	const open = chosen ?? props.open;
	const words = areOneWord([...lane.own, ...lane.original]);
	const median = medianOf(tokensOutOf(lane.own));
	const from = medianOf(tokensOutOf(lane.original));
	const { address } = lane;
	// the one place a lab is read: an open call's, and again only when its own rounds changed
	const reading = useReadJson<LabDetail>(
		open ? `/api/labs/${encodeURIComponent(lane.lab)}` : undefined,
		props.version,
	);
	const lab = reading && "value" in reading ? reading.value : undefined;
	const asks = (lab?.rounds ?? [])
		.filter((round) => round.kind === "ask" && round.variant === lane.variant)
		.flatMap((round) => round.tries);
	return (
		<section
			className={open ? "callsec open" : "callsec"}
			data-testid="idea-call"
			data-component="experiment-call"
		>
			<button
				type="button"
				className="cs-head"
				aria-expanded={open}
				onClick={() => setChosen(!open)}
			>
				<span className="cs-caret" aria-hidden="true">
					{open ? "▾" : "▸"}
				</span>
				<span className="cs-name">
					{lane.name} <small>{lane.lab}</small>
				</span>
				{props.checks.map((check) => (
					<span className="cs-check" key={check}>
						<small>{check}</small>
						<CheckFigures
							check={check}
							count={lane.counts.get(check)}
							original={idea ? lane.originalCounts.get(check) : undefined}
						/>
					</span>
				))}
				{!words && median !== undefined && (
					<span className="cs-check">
						<small>tokens</small>
						<span className="chk-fig">
							<span>
								<b>{tokensOf(Math.round(median))}</b>
							</span>
							{idea && from !== undefined && (
								<small>
									from {tokensOf(Math.round(from))},{" "}
									{ratioWords(medianOf(lengthsAgainstOriginal([lane])))}
								</small>
							)}
						</span>
					</span>
				)}
				<span className="cs-tries">
					{countOf(
						lane.own
							.filter((round) => round.kind === "try")
							.reduce((sum, round) => sum + round.tryCount, 0),
						"try",
						"tries",
					)}
				</span>
			</button>
			{open && (
				<div className="cs-body">
					{lane.differsBy !== undefined && (
						<p className="misfit" data-testid="case-differs">
							What was sent differs from the recorded call by {lane.differsBy}{" "}
							tokens.
						</p>
					)}
					{lane.verdict?.standing && lane.verdict.standing !== "baseline" && (
						<p className="f" data-testid="original-verdict">
							<StandingChip idea={lane.verdict} /> {lane.verdict.found}
						</p>
					)}
					{props.change && <Change change={props.change} />}
					{words ? (
						<Tally lane={lane} compared={idea !== undefined} />
					) : !lab ? (
						<p className="f">
							{reading && "problem" in reading
								? `the lab ${lane.lab} could not be read (${reading.problem}); trying again`
								: "reading the lab…"}
						</p>
					) : (
						<div className={idea ? "sides" : "sides one"}>
							<Replies
								title={idea ? "This idea" : undefined}
								tries={triesOf(lab, lane.own)}
								first={props.first}
								find={props.find}
								reads={props.reads}
							/>
							{idea && (
								<Replies
									title="Original context"
									tries={triesOf(lab, lane.original)}
									first={props.first}
									find={props.find}
									reads={props.reads}
								/>
							)}
						</div>
					)}
					{asks.length > 0 && (
						<section className="asks" data-testid="idea-asked">
							<h5>
								Asked of its replies <small>by the agent</small>
							</h5>
							{asks.map((ask) => (
								<p key={ask.address}>
									<b>{ask.question}</b>{" "}
									<span className="f">of try {ask.n}</span>
									<br />
									{ask.status === "sending"
										? "asking…"
										: (ask.reply ?? ask.error)}
								</p>
							))}
						</section>
					)}
					<div className="cs-more">
						{address && (
							<button type="button" onClick={() => props.onOpenCall(address)}>
								open the recorded call
							</button>
						)}
						<RoundContext
							lab={{ name: lane.lab }}
							variant={lane.variant}
							version={props.version}
						/>
					</div>
				</div>
			)}
		</section>
	);
}

/** One-word replies: each answer, how often it came here and from the original context, both columns on one scale. */
function Tally(props: { lane: CallLane; compared: boolean }) {
	const own = new Map(tallyOf(props.lane.own));
	const original = new Map(tallyOf(props.lane.original));
	const words = [...new Set([...own.keys(), ...original.keys()])];
	const most = Math.max(1, ...own.values(), ...original.values());
	const bar = (n: number, className: string) => (
		<span className="tb">
			<span>
				<i className={className} style={{ width: `${(n / most) * 100}%` }} />
			</span>
			{n}
		</span>
	);
	return (
		<table className="tallies" data-testid="reply-tally">
			<thead>
				<tr>
					<th>reply</th>
					{props.compared && <th>this idea</th>}
					<th>original context</th>
				</tr>
			</thead>
			<tbody>
				{words.map((word) => (
					<tr key={word}>
						<td className="mono">{word}</td>
						{props.compared && <td>{bar(own.get(word) ?? 0, "own")}</td>}
						<td>{bar(original.get(word) ?? 0, "from")}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

// ── replies ──────────────────────────────────────────────────────────────

const REPLIES_FIRST = 2;

function foundIn(text: string, words: string): number[] {
	const needle = words.trim().toLowerCase();
	if (!needle) return [];
	const starts: number[] = [];
	const haystack = text.toLowerCase();
	for (
		let at = haystack.indexOf(needle);
		at !== -1;
		at = haystack.indexOf(needle, at + needle.length)
	)
		starts.push(at);
	return starts;
}

function Replies(props: {
	title?: string;
	tries: LabTry[];
	first: RepliesFirst;
	find: string;
	reads: string[];
}) {
	const [whole, setWhole] = useState(false);
	const ordered = inOrder(props.tries, props.first);
	const held = props.find.trim()
		? ordered.filter((each) => foundIn(each.reply ?? "", props.find).length > 0)
		: ordered;
	const shown = whole ? held : held.slice(0, REPLIES_FIRST);
	return (
		<section className="replies">
			{props.title && (
				<h5>
					{props.title}{" "}
					<small>{countOf(props.tries.length, "try", "tries")}</small>
				</h5>
			)}
			{shown.map((each) => (
				<Reply
					key={each.address}
					tryShown={each}
					find={props.find}
					reads={props.reads}
					wanted={props.first.kind !== "newest" && isFirst(each, props.first)}
				/>
			))}
			{held.length > shown.length && (
				<button
					type="button"
					className="cost-rest"
					onClick={() => setWhole(true)}
				>
					{held.length - shown.length} more
				</button>
			)}
			{held.length === 0 && (
				<p className="f">
					{props.find.trim()
						? "None holds these words."
						: "Not sent on this call."}
				</p>
			)}
		</section>
	);
}

/** A reply, cut until pressed; one that was asked for (a failure) comes whole. */
function Reply(props: {
	tryShown: LabTry;
	find: string;
	reads: string[];
	wanted: boolean;
}) {
	const { tryShown: each } = props;
	const [chosen, setChosen] = useState<boolean>();
	const open = chosen ?? props.wanted;
	const text =
		each.status === "failed"
			? (each.error ?? "failed")
			: props.reads.length > 0 && each.status === "answered"
				? asRead(each, props.reads)
				: (each.reply ?? "");
	return (
		<article
			className={`reply st-${each.status}${open ? " open" : ""}`}
			data-testid="reply"
			data-status={each.status}
		>
			<button
				type="button"
				aria-expanded={open}
				title={open ? "fold" : "show whole"}
				onClick={() => setChosen(!open)}
			>
				<span>try {each.n}</span>
				<span>
					{each.status === "sending"
						? "sending…"
						: each.status === "failed"
							? "no reply"
							: `${tokensOf(each.usage?.output)} tokens`}
				</span>
				{each.tookMs !== undefined && <span>{clockWords(each.tookMs)}</span>}
				{each.cost !== null && <span>{dollarsOf(each.cost)}</span>}
				{each.grades?.map((grade) => (
					<span
						key={`${grade.by}:${grade.check}`}
						className={grade.pass ? "g-pass" : "g-not"}
						title={`by ${grade.by}`}
					>
						{markWords(grade)}
					</span>
				))}
			</button>
			<pre>
				<MarkedText
					text={text}
					found={foundIn(text, props.find)}
					length={props.find.trim().length}
				/>
			</pre>
		</article>
	);
}

// ── the peers ────────────────────────────────────────────────────────────

function Peers(props: { experiment: ExperimentDetail; idea: ExperimentIdea }) {
	const { peers } = props.experiment.mandate;
	if (peers.length === 0) return null;
	const variants = new Set(props.idea.cases.map((each) => each.variant));
	return (
		<section
			className="peers"
			data-testid="idea-peers"
			data-component="experiment-peers"
		>
			<h4>Peers</h4>
			{peers.map((peer) => {
				const found = props.experiment.verdicts.filter(
					(verdict) =>
						verdict.by !== "agent" &&
						verdict.by.peer === peer.name &&
						variants.has(verdict.variant),
				);
				return (
					<p key={peer.name}>
						<b>{peer.name}</b>{" "}
						{found.map((verdict) => verdict.what).join(" · ") || (
							<span className="f">has not read it</span>
						)}
					</p>
				);
			})}
		</section>
	);
}
