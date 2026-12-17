// One judged pair as it is read: a quiet row (its outcome as a dot, its two grades, the criteria that differ), and opened,
// the judge's reason in the versions' names, the two answers side by side (the picked one's edge lit, the words that differ
// tinted, an dedicated judge's flags underlined where they are), the grades that differ, and the case's sources one press away.
import type {
	CaseFacts,
	ComparedPair,
	ComparedReply,
	Comparison,
	ExperimentComparisons,
	PairResult,
	ReplyFlag,
	Side,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { labOfVariant } from "../idea-pane";
import { CallLine } from "./calls";
import { CaseSources } from "./case-sources";
import { numberOf, VersionNumber } from "./version-name";

/** In the order they come first: what the new version lost is what there is to learn. */
export const RESULTS: PairResult[] = ["lost", "won", "tied", "no pick"];

/** A few lines, and a press that gives the rest. */
export function Block(props: {
	className: string;
	lines: ReactNode;
	children: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	return (
		<div className={`cp-block ${props.className}`}>
			<button
				type="button"
				className="cp-lines"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			>
				{props.lines}
				<i aria-hidden="true">{open ? "▾" : "▸"}</i>
			</button>
			{open && <div className="cp-whole">{props.children}</div>}
		</div>
	);
}

/** A pair judged as a dot, hollow where no judge picked: no side wins a pair as a whole (criterion-verdicts#D2). */
export function Outcome({ result }: { result: PairResult }) {
	const word = result === "no pick" ? "no pick" : "judged";
	return (
		<span className="cp-outcome">
			<i
				className={`cp-dot${result === "no pick" ? " is-no-pick" : ""}`}
				aria-hidden="true"
			/>
			<span className="cp-sr">{word}</span>
		</span>
	);
}

/** `a`'s and `b`'s names, as the versions are numbered. */
export const namesOf = (
	held: ExperimentComparisons,
	comparison: Comparison,
) => ({
	a: numberOf(held, comparison.a),
	b: numberOf(held, comparison.b),
});

/** The pair's picks per criterion, as chips; none while its judges are out (criterion-verdicts#D2). */
export function DiffChips(props: {
	pair: ComparedPair;
	names: { a: string; b: string };
}) {
	const picks = Object.entries(props.pair.criteria ?? {});
	return picks.length ? (
		<PickChips picks={picks} names={props.names} first={props.pair.first} />
	) : null;
}

/** A judge's why numbers the sides `1:` and `2:` in the order it was shown them, blind: 1 is the side shown `first`. Each said by its version's name instead. */
export const whyNamed = (
	why: string | undefined,
	names: { a: string; b: string },
	first: Side,
) => {
	const second: Side = first === "a" ? "b" : "a";
	return why
		?.replace(/(^|[;.]\s*)1:/g, `$1${names[first]}:`)
		.replace(/(^|[;.]\s*)2:/g, `$1${names[second]}:`);
};

const PICK = {
	a: ["up", "+"],
	b: ["down", "−"],
	tie: ["", "="],
} as const;

/** Each criterion's pick on the pair (criterion-verdicts#D2): `clear +` for the first version, `−` the other, `=` a tie; its reason on hover. */
function PickChips(props: {
	picks: [string, NonNullable<ComparedPair["criteria"]>[string]][];
	names: { a: string; b: string };
	first: Side;
}) {
	return (
		<span className="cp-chips" data-testid="pair-criteria">
			{props.picks.map(([name, { pick, why }]) => (
				<span
					key={name}
					className={`cp-chip ${PICK[pick][0]}`}
					title={whyNamed(why, props.names, props.first)}
				>
					{name} <b>{PICK[pick][1]}</b>
				</span>
			))}
		</span>
	);
}

const wordKey = (word: string) =>
	word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** Each word of `mine` and whether the other answer lacks it: case and punctuation set aside. */
function wordsApart(
	mine: string,
	other: string,
): { text: string; apart: boolean }[] {
	const left = new Map<string, number>();
	for (const word of other.split(/\s+/)) {
		const key = wordKey(word);
		if (key) left.set(key, (left.get(key) ?? 0) + 1);
	}
	return mine.split(/(\s+)/).map((text) => {
		const key = wordKey(text);
		if (!key) return { text, apart: false };
		const count = left.get(key) ?? 0;
		if (count > 0) left.set(key, count - 1);
		return { text, apart: count === 0 };
	});
}

/** Where each flag sits in the text, first found, the overlapping ones dropped. */
function flagSpans(text: string, flags: ReplyFlag[]) {
	const lower = text.toLowerCase();
	const spans = flags.flatMap((flag) => {
		const at = text.indexOf(flag.text);
		const found = at >= 0 ? at : lower.indexOf(flag.text.toLowerCase());
		return found >= 0
			? [{ from: found, to: found + flag.text.length, flag }]
			: [];
	});
	spans.sort((one, other) => one.from - other.from);
	return spans.filter(
		(span, at) => at === 0 || span.from >= (spans[at - 1]?.to ?? 0),
	);
}

/** An answer's text: the words the other lacks tinted, each flag underlined with its why. */
function AnswerText(props: {
	text: string;
	other: string;
	flags: ReplyFlag[];
}) {
	const { text } = props;
	const tinted = (part: string, key: string) =>
		wordsApart(part, props.other).map((word, at) =>
			word.apart ? (
				// biome-ignore lint/suspicious/noArrayIndexKey: a text's words keep their order.
				<ins key={`${key} ${at}`}>{word.text}</ins>
			) : (
				word.text
			),
		);
	const spans = flagSpans(text, props.flags);
	const out: ReactNode[] = [];
	let at = 0;
	for (const span of spans) {
		if (span.from > at)
			out.push(...tinted(text.slice(at, span.from), `t${at}`));
		out.push(
			<mark
				key={`f${span.from}`}
				className="cp-flag"
				title={`${span.flag.criterion}: ${span.flag.why}`}
			>
				{tinted(text.slice(span.from, span.to), `f${span.from}`)}
			</mark>,
		);
		at = span.to;
	}
	if (at < text.length) out.push(...tinted(text.slice(at), `t${at}`));
	return <div className="cp-text">{out}</div>;
}

/** The flags no span of the text holds: said under it, so none is lost. */
function LooseFlags(props: { text: string; flags: ReplyFlag[] }) {
	const placed = new Set(
		flagSpans(props.text, props.flags).map((span) => span.flag),
	);
	const loose = props.flags.filter((flag) => !placed.has(flag));
	if (!loose.length) return null;
	return (
		<ul className="cp-loose">
			{loose.map((flag) => (
				<li key={`${flag.criterion} ${flag.text}`}>
					<q>{flag.text}</q> {flag.why}
				</li>
			))}
		</ul>
	);
}

/** The two answers, side by side; the picked one's edge lit. */
function Answers(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair: ComparedPair;
}) {
	const { pair } = props;
	return (
		<div className="cp-two">
			{(["a", "b"] as const).map((side) => {
				const other = pair[side === "a" ? "b" : "a"];
				const reply: ComparedReply = pair[side];
				const flags = reply.flags ?? [];
				return (
					<section key={side}>
						<h5>
							<span>
								<VersionNumber held={props.held} of={props.comparison[side]} />
								{side === "a" && <small className="cp-new"> new</small>}
							</span>
						</h5>
						<AnswerText text={reply.text} other={other.text} flags={flags} />
						<LooseFlags text={reply.text} flags={flags} />
						{reply.translation && (
							<div className="cp-translated">{reply.translation}</div>
						)}
						<footer className="cp-foot">
							{reply.checks?.map((check) => (
								<span
									key={check.name}
									className={`cp-chip det ${check.pass === null ? "" : check.pass ? "is-pass" : "is-fail"}`}
									title={`deterministic · programmatic grader${check.why ? `: ${check.why}` : check.pass === null ? ": could not run" : ""}`}
								>
									{check.pass === null ? "–" : check.pass ? "✓" : "✗"}{" "}
									{check.name}
									{check.guardrail && (
										<span className="cp-sr"> (guardrail)</span>
									)}
								</span>
							))}
							{flags.length > 0 && (
								<span className="cp-chip is-fail">{flags.length} flagged</span>
							)}
							<span className="cp-meta">
								{reply.words} words · <CallLine reply={reply} />
							</span>
						</footer>
					</section>
				);
			})}
		</div>
	);
}

/** Opened: each criterion and the side its grader picked, its why on hover. */
function PicksBySide(props: {
	pair: ComparedPair;
	names: { a: string; b: string };
}) {
	const picks = Object.entries(props.pair.criteria ?? {});
	if (!picks.length) return null;
	return (
		<table className="cp-grades" data-testid="pair-picks">
			<thead>
				<tr>
					<th>picks</th>
					<td>{props.names.a}</td>
					<td>{props.names.b}</td>
				</tr>
			</thead>
			<tbody>
				{picks.map(([name, { pick, why }]) => (
					<tr
						key={name}
						className={pick === "tie" ? "is-same" : ""}
						title={whyNamed(why, props.names, props.pair.first)}
					>
						<th>{name}</th>
						<td className={pick === "a" ? "hi" : ""}>
							{pick === "a" ? "✓" : ""}
						</td>
						<td className={pick === "b" ? "hi" : ""}>
							{pick === "b" ? "✓" : ""}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** The two samples' addresses, to copy into a command. */
function Addresses({ pair }: { pair: ComparedPair }) {
	return (
		<details className="cp-addresses">
			<summary>samples</summary>
			{(["a", "b"] as const).map((side) => (
				<p key={side}>
					<code>{pair[side].address}</code>{" "}
					<button
						type="button"
						className="cp-link"
						onClick={() =>
							void navigator.clipboard?.writeText(pair[side].address)
						}
					>
						copy
					</button>
				</p>
			))}
			{(["a", "b"] as const).map(
				(side) =>
					pair[side].raw !== undefined && (
						<details key={`raw ${side}`}>
							<summary>
								{side === "a" ? "first" : "second"} as the API gave it
							</summary>
							<pre>{pair[side].raw}</pre>
						</details>
					),
			)}
		</details>
	);
}

/** A pair opened. */
export function PairOpen(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair: ComparedPair;
	facts: CaseFacts | undefined;
}) {
	const [sources, setSources] = useState(false);
	const names = namesOf(props.held, props.comparison);
	return (
		<div className="cp-open">
			<div className={sources ? "cp-beside" : undefined}>
				<Answers {...props} />
				{sources && props.facts && (
					<aside className="cp-sources">
						<CaseSources facts={props.facts} />
					</aside>
				)}
			</div>
			<div className="cp-under">
				<PicksBySide pair={props.pair} names={names} />
				<span className="cp-grow" />
				{props.facts && (
					<button
						type="button"
						className="cp-link"
						aria-pressed={sources}
						onClick={() => setSources(!sources)}
					>
						{sources ? "hide the sources" : "sources"}
					</button>
				)}
				<Addresses pair={props.pair} />
			</div>
		</div>
	);
}

/** The case a pair is of, and its lab: both as its version has them. */
export function PairCase({ pair }: { pair: ComparedPair }) {
	const lab = labOfVariant(/^v:([^/]+)/.exec(pair.a.address)?.[1] ?? "");
	return (
		<>
			{pair.case} {lab !== pair.case && <small>{lab}</small>}
		</>
	);
}
