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
import {
	type CSSProperties,
	type MouseEvent,
	type RefObject,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	partsRead,
	type ReplyPart,
	RoundContext,
	replyPartsOf,
	replyWordsOf,
	TextDiff,
} from "../lab";
import { countOf, dollarsOf, tokensOf } from "../lib/amount-words";
import { clockWords } from "../lib/clock";
import { JsonViewer } from "../lib/json-viewer";
import { foundIn, MarkedText } from "../lib/marked-text";
import { sideOf } from "../lib/side-by-side";
import { useReadJson } from "../lib/use-read-json";
import { type CallColumns, CallsTable, LostOf } from "./calls-table";
import { useChanges, type VariantChange } from "./changes";
import { PROPOSAL_WORDS } from "./experiment-words";
import {
	AnsweredAsks,
	JudgedMark,
	Moment,
	SentAt,
	StandingChip,
	sentenceOf,
} from "./idea-parts";
import {
	areOneWord,
	type CallLane,
	hasReply,
	type IdeaRow,
	lengthsAgainstOriginal,
	lostOf,
	medianOf,
	type RepliesFirst,
	tallyOf,
	tokensOutOf,
	triesOf,
} from "./idea-rows";
import { CheckFigures, markWords, ratioWords } from "./marks";

export function IdeaPane(props: {
	experiment: ExperimentDetail;
	row: IdeaRow;
	checks: string[];
	find: string;
	first: RepliesFirst;
	/** The call the address names, when it names one of these. */
	named?: { variant: string };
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
	const { first } = props;
	const asked = useMemo(
		() =>
			first.kind === "newest"
				? undefined
				: (lane: CallLane) => countFirst(lane.own, first) > 0,
		[first],
	);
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
			<CallsTable
				lanes={row.lanes}
				checks={props.checks}
				compared={idea !== undefined}
				asked={asked}
				named={props.named}
			>
				{(lane, line) => (
					<CallSection
						key={lane.variant}
						{...line}
						lane={lane}
						idea={idea}
						change={alike ? undefined : read.get(lane.variant)}
						first={props.first}
						find={props.find}
						reads={whole ? [] : reads}
						onOpenCall={props.onOpenCall}
					/>
				)}
			</CallsTable>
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
				{idea.foundAt && !idea.words && (
					<Moment at={idea.foundAt} what="the agent's verdict," />
				)}
			</p>
			{idea.words && (
				<p>
					You, <Moment at={idea.words.at} what="said" />: “{idea.words.words}”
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
	columns: CallColumns;
	change?: VariantChange;
	open: boolean;
	onToggle: () => void;
	first: RepliesFirst;
	find: string;
	/** The paths to show of each reply; none, the whole. */
	reads: string[];
	onOpenCall: (address: string) => void;
}) {
	const { lane, idea, open, columns } = props;
	// its lab's rounds as they stand: the lab and its context are read again when one was sent, answered or graded
	const version = useMemo(
		() => (open ? JSON.stringify([lane.own, lane.original]) : ""),
		[open, lane],
	);
	const words = areOneWord([...lane.own, ...lane.original]);
	const median = medianOf(tokensOutOf(lane.own));
	const from = medianOf(tokensOutOf(lane.original));
	const { address } = lane;
	// the original context has no reply here: the idea's stand alone, beside nothing to hold them against
	const alone = idea !== undefined && !hasReply(lane.original);
	// the one place a lab is read: an open call's, and again only when its own rounds changed
	const reading = useReadJson<LabDetail>(
		open ? `/api/labs/${encodeURIComponent(lane.lab)}` : undefined,
		version,
	);
	const lab = reading && "value" in reading ? reading.value : undefined;
	// a title, the replies of the side that has most, "n more": the two sides share these lines, so their replies stand level
	const tryCountOf = (rounds: ExperimentRound[]) =>
		rounds.reduce((sum, round) => sum + round.tryCount, 0);
	const rows = Math.max(tryCountOf(lane.own), tryCountOf(lane.original)) + 2;
	const asks = (lab?.rounds ?? [])
		.filter((round) => round.kind === "ask" && round.variant === lane.variant)
		.flatMap((round) => round.tries);
	return (
		<section
			className={open ? "callsec open" : "callsec"}
			data-testid="idea-call"
			data-component="experiment-call"
			data-variant={lane.variant}
		>
			<button
				type="button"
				className="cs-head"
				aria-expanded={open}
				onClick={props.onToggle}
			>
				<span className="cs-caret" aria-hidden="true">
					{open ? "▾" : "▸"}
				</span>
				<span className="cs-name">
					{lane.address ? (
						<>
							<span>{lane.name}</span> <small>{lane.lab}</small>
						</>
					) : (
						<span>{lane.lab}</span>
					)}
					<LostOf lane={lane} />
				</span>
				{columns.checks.map((check) => (
					<span key={check.name}>
						{lane.counts.get(check.name)?.[1] ? (
							<CheckFigures
								check={check.name}
								count={lane.counts.get(check.name)}
								original={
									check.from ? lane.originalCounts.get(check.name) : undefined
								}
							/>
						) : null}
					</span>
				))}
				{columns.tokens && (
					<span className="chk-fig">
						{!words && median !== undefined && (
							<>
								<b>{tokensOf(Math.round(median))}</b>
								{idea && from !== undefined && (
									<small>
										{columns.tokens.from &&
											`from ${tokensOf(Math.round(from))}, `}
										{ratioWords(medianOf(lengthsAgainstOriginal([lane])))}
									</small>
								)}
							</>
						)}
					</span>
				)}
				{columns.tries && (
					<span className="r">
						{lane.own
							.filter((round) => round.kind === "try")
							.reduce((sum, round) => sum + round.tryCount, 0)}
					</span>
				)}
				<SentAt at={lane.at} rounds={lane.own} />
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
							<StandingChip idea={lane.verdict} /> {lane.verdict.found}{" "}
							{lane.verdict.foundAt && (
								<Moment at={lane.verdict.foundAt} what="the agent's verdict," />
							)}
						</p>
					)}
					{props.change && <Change change={props.change} />}
					{alone && (
						<NoOriginal
							rounds={lane.original}
							tries={lab && triesOf(lab, lane.original)}
						/>
					)}
					{words ? (
						<Tally
							own={idea && lane.own}
							original={alone ? undefined : lane.original}
						/>
					) : !lab ? (
						<p className="f">
							{reading && "problem" in reading
								? `the lab ${lane.lab} could not be read (${reading.problem}); trying again`
								: "reading the lab…"}
						</p>
					) : (
						<div
							className={idea && !alone ? "sides" : "sides one"}
							style={{ "--rows": rows } as CSSProperties}
						>
							<Replies
								title={idea ? "This idea" : undefined}
								tries={triesOf(lab, lane.own)}
								first={props.first}
								find={props.find}
								reads={props.reads}
								alone={!idea || alone}
							/>
							{idea && !alone && (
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
							version={version}
						/>
					</div>
				</div>
			)}
		</section>
	);
}

/** In the place of the original context's replies on a call where it has none. */
function NoOriginal(props: {
	rounds: ExperimentRound[];
	/** Absent until its lab is read. */
	tries?: LabTry[];
}) {
	const { rounds, tries } = props;
	const lost = lostOf(rounds);
	const why = tries?.findLast((each) => each.error)?.error;
	return (
		<p className="no-original" data-testid="no-original">
			<b>Original context</b>{" "}
			{rounds.some((round) => round.sending)
				? "sending…"
				: lost > 0
					? `no reply${lost > 1 ? ` in ${lost} tries` : ""}${why ? `: ${why}` : ""}`
					: "not sent on this call"}
		</p>
	);
}

/** One-word replies: each answer, how often it came from the idea and from the original context, both columns on one scale. */
function Tally(props: {
	own?: ExperimentRound[];
	original?: ExperimentRound[];
}) {
	const own = new Map(tallyOf(props.own ?? []));
	const original = new Map(tallyOf(props.original ?? []));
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
					{props.own && <th>this idea</th>}
					{props.original && <th>original context</th>}
				</tr>
			</thead>
			<tbody>
				{words.map((word) => (
					<tr key={word}>
						<td className="mono">{word}</td>
						{props.own && <td>{bar(own.get(word) ?? 0, "own")}</td>}
						{props.original && <td>{bar(original.get(word) ?? 0, "from")}</td>}
					</tr>
				))}
			</tbody>
		</table>
	);
}

// ── replies ──────────────────────────────────────────────────────────────

const REPLIES_FIRST = 2;

function Replies(props: {
	title?: string;
	tries: LabTry[];
	first: RepliesFirst;
	find: string;
	reads: string[];
	/** Nothing stands beside them. */
	alone?: boolean;
}) {
	const [whole, setWhole] = useState(false);
	const ordered = inOrder(props.tries, props.first);
	// the replies there as the call was opened stay drawn as newer ones come
	const [oldest] = useState(ordered[REPLIES_FIRST - 1]?.n);
	const held = props.find.trim()
		? ordered.filter(
				(each) => foundIn(replyWordsOf(each), props.find).length > 0,
			)
		: ordered;
	const shown = whole
		? held
		: held.filter(
				(each, at) =>
					at < REPLIES_FIRST ||
					(props.first.kind === "newest" &&
						oldest !== undefined &&
						each.n >= oldest),
			);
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
					wanted={
						(props.first.kind !== "newest" && isFirst(each, props.first)) ||
						// one reply and nothing beside it: there is room, and nothing to compare
						(props.alone === true && props.tries.length === 1)
					}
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

/** A reply, cut until pressed; one that was asked for (a failure), or alone on its call, comes whole. */
function Reply(props: {
	tryShown: LabTry;
	find: string;
	reads: string[];
	wanted: boolean;
}) {
	const { tryShown: each } = props;
	// what did not pass first: it is what is left where the line is short
	const marks = [...(each.grades ?? [])].sort(
		(a, b) => Number(a.pass) - Number(b.pass),
	);
	const [chosen, setChosen] = useState<boolean>();
	const open = chosen ?? props.wanted;
	const body = useRef<HTMLDivElement>(null);
	const long = useIsLong(body);
	const cut = long && !open;
	// what was pressed stays where it is, however much goes or comes above it
	const pressed = useRef<{ button: HTMLElement; top: number }>(undefined);
	const toggle = (event: MouseEvent<HTMLElement>) => {
		const button = event.currentTarget;
		pressed.current = { button, top: button.getBoundingClientRect().top };
		setChosen(!open);
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: once it is opened or folded.
	useLayoutEffect(() => {
		const { button, top } = pressed.current ?? {};
		pressed.current = undefined;
		const scroller = sideOf(button);
		if (button && scroller && top !== undefined)
			scroller.scrollTop += button.getBoundingClientRect().top - top;
	}, [open]);
	const parts: ReplyPart[] =
		each.status === "failed"
			? [{ text: each.error ?? "failed" }]
			: props.reads.length > 0 && each.status === "answered"
				? partsRead(each, props.reads)
				: replyPartsOf(each);
	return (
		<article
			className={`reply st-${each.status}${cut ? " cut" : ""}`}
			data-testid="reply"
			data-status={each.status}
		>
			<button
				type="button"
				aria-expanded={!cut}
				title={open ? "fold" : "show whole"}
				onClick={toggle}
			>
				<span>try {each.n}</span>
				<span>
					{each.status === "sending"
						? "sending…"
						: each.status === "failed"
							? "no reply"
							: `${tokensOf(each.usage?.output)} tokens`}
				</span>
				{each.tookMs !== undefined && (
					<span className="rp-took">{clockWords(each.tookMs)}</span>
				)}
				{each.sentAt && <Moment at={each.sentAt} what="sent" />}
				{each.cost !== null && (
					<span className="rp-cost">{dollarsOf(each.cost)}</span>
				)}
				{marks.length > 0 && (
					<span
						className="rp-marks"
						title={marks
							.map((grade) => `${markWords(grade)} by ${grade.by}`)
							.join(", ")}
					>
						{marks.map((grade, at) => (
							<span
								key={`${grade.by}:${grade.check}`}
								className={grade.pass ? "g-pass" : "g-not"}
							>
								{at > 0 && " "}
								{markWords(grade)}
							</span>
						))}
					</span>
				)}
			</button>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: the keyboard has the buttons above and below it. */}
			<div
				className="rp-body"
				ref={body}
				onClickCapture={(event) => {
					// cut, a press anywhere opens it, and folds nothing in it; a selection is no press
					if (!cut || getSelection()?.toString()) return;
					event.preventDefault();
					event.stopPropagation();
					setChosen(true);
				}}
			>
				{parts.map((part, at) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a reply's blocks keep their order.
					<div className="rp-part" key={at}>
						{part.tool && (
							<div className="rp-tool">
								tool <b>{part.tool}</b>
							</div>
						)}
						{"text" in part ? (
							<pre>
								<MarkedText text={part.text} find={props.find} />
							</pre>
						) : (
							<JsonViewer
								value={part.value}
								path={part.path}
								toolbar={false}
								whole
								find={props.find}
							/>
						)}
					</div>
				))}
			</div>
			{long && (
				<button type="button" className="showall" onClick={toggle}>
					{open ? "fold" : "show all"}
				</button>
			)}
		</article>
	);
}

/** What a folded reply shows, in pixels, as its style says: twelve lines, what a few sentences and a tool call take. */
const FOLDED = 216;
/** It is folded only to hide four lines or more. */
const HIDDEN_LEAST = 72;

/** Whether it is worth folding, at the width it has. */
function useIsLong(body: RefObject<HTMLElement | null>): boolean {
	const [long, setLong] = useState(false);
	useLayoutEffect(() => {
		const { current } = body;
		if (!current) return;
		// its parts, not its box: the box is shorter once folded
		const measure = () => {
			const first = current.firstElementChild?.getBoundingClientRect().top ?? 0;
			const last =
				current.lastElementChild?.getBoundingClientRect().bottom ?? 0;
			setLong(last - first >= FOLDED + HIDDEN_LEAST);
		};
		measure();
		const sized = new ResizeObserver(measure);
		for (const part of current.children) sized.observe(part);
		return () => sized.disconnect();
	});
	return long;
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
						{found.map((verdict) => (
							<span key={verdict.at} className="peer-found">
								{verdict.what}{" "}
								<Moment at={verdict.at} what={`${peer.name}'s verdict,`} />
							</span>
						))}
						{found.length === 0 && <span className="f">has not read it</span>}
					</p>
				);
			})}
		</section>
	);
}
