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
} from "@graph-bench/contracts";
import { criteriaDiffering } from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { labOfVariant } from "../idea-pane";
import { CallLine } from "./calls";
import { CaseSources } from "./case-sources";
import { nameOf } from "./comparisons-reading";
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

/** An outcome as a dot; its word is there for readers and copy, not for the eye. */
export function Outcome({ result }: { result: PairResult }) {
	return (
		<span className="cp-outcome">
			<i
				className={`cp-dot is-${result.replace(" ", "-")}`}
				aria-hidden="true"
			/>
			<span className="cp-sr">{result}</span>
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

/** The criteria whose two grades differ, as chips: `clear 3·4`; a pair with none says so. */
export function DiffChips(props: { pair: ComparedPair }) {
	const picks = Object.entries(props.pair.criteria ?? {});
	if (picks.length) return <PickChips picks={picks} />;
	const differing = criteriaDiffering(props.pair);
	if (!differing) return null;
	return (
		<span className="cp-chips" data-testid="pair-criteria">
			{differing.differ.length ? (
				differing.differ.map((each) => (
					<span key={each.name} className="cp-chip">
						{each.name} <b>{each.a}</b>·<b>{each.b}</b>
					</span>
				))
			) : (
				<span className="cp-chip">same grades</span>
			)}
		</span>
	);
}

const PICK = {
	a: ["up", "+"],
	b: ["down", "−"],
	tie: ["", "="],
} as const;

/** Each criterion's pick on the pair (criterion-verdicts#D2): `clear +` for the first version, `−` the other, `=` a tie; its reason on hover. */
function PickChips(props: {
	picks: [string, NonNullable<ComparedPair["criteria"]>[string]][];
}) {
	return (
		<span className="cp-chips" data-testid="pair-criteria">
			{props.picks.map(([name, { pick, why }]) => (
				<span key={name} className={`cp-chip ${PICK[pick][0]}`} title={why}>
					{name} <b>{PICK[pick][1]}</b>
				</span>
			))}
		</span>
	);
}

/** The judge's sentence in the versions' names: it reads them blind as 1 and 2, the first the one it was shown first. */
function whyIn(
	pair: ComparedPair,
	names: { a: string; b: string },
): ReactNode[] {
	const shown = [pair.first, pair.first === "a" ? "b" : "a"] as const;
	return (pair.why ?? "").split(/((?:^|; )[12]:)/).map((part, at) => {
		const said = /^(; )?([12]):$/.exec(part);
		if (!said) return part;
		const side = shown[Number(said[2]) - 1] ?? "a";
		return (
			// biome-ignore lint/suspicious/noArrayIndexKey: the sentence's parts keep their order.
			<span key={at}>
				{said[1]}
				<b>{names[side]}:</b>
			</span>
		);
	});
}

/** The judge, attributed; pressed, what was asked and which it was shown first. */
function JudgeLine(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair: ComparedPair;
	facts: CaseFacts | undefined;
}) {
	const { pair, held, comparison } = props;
	const names = namesOf(held, comparison);
	const pickOf = (result: PairResult | undefined) =>
		result === "tied"
			? "no difference"
			: result === "no pick"
				? result
				: nameOf(held, comparison[result === "won" ? "a" : "b"]);
	return (
		<Block
			className="one"
			lines={
				<>
					<span className="cp-line cp-judge">
						<span className="cp-who">judge</span>
						<span>
							{(pair.result === "tied" || pair.result === "no pick") && (
								<b>{pickOf(pair.result)}. </b>
							)}
							{whyIn(pair, names)}
						</span>
					</span>
					{pair.calibration && (
						<span className="cp-line cp-judge" data-testid="calibration-pick">
							<span className="cp-who">you</span>
							<span>
								{pickOf(pair.calibration.result)}
								{pair.calibration.why && `: ${pair.calibration.why}`}
							</span>
						</span>
					)}
				</>
			}
		>
			{/* the line shows the reason cut to one line: whole here only when it is longer */}
			{(pair.why?.length ?? 0) > 140 && (
				<p className="cp-why-whole">{whyIn(pair, names)}</p>
			)}
			<p>the judge was shown {nameOf(held, comparison[pair.first])} first</p>
		</Block>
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
				const picked = pair.result === (side === "a" ? "won" : "lost");
				const reply: ComparedReply = pair[side];
				const flags = reply.flags ?? [];
				return (
					<section key={side} className={picked ? "is-won" : ""}>
						<h5>
							<span>
								<VersionNumber held={props.held} of={props.comparison[side]} />
								{side === "a" && <small className="cp-new"> new</small>}
							</span>
							{picked && <em>picked</em>}
							{reply.grade !== undefined && <b>{reply.grade}</b>}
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

/** The grades that differ, the higher one marked; every criterion on demand. */
function Grades(props: {
	pair: ComparedPair;
	names: { a: string; b: string };
}) {
	const [all, setAll] = useState(false);
	const { a, b } = props.pair;
	if (!a.grades || !b.grades) return null;
	const rows = Object.entries(a.grades).map(([name, mine]) => ({
		name,
		a: mine,
		b: b.grades?.[name],
	}));
	const differ = rows.filter((row) => row.b !== undefined && row.b !== row.a);
	const shown = all ? rows : differ;
	return (
		<div className="cp-grades-at">
			{shown.length > 0 && (
				<table className="cp-grades" data-testid="pair-grades">
					<thead>
						<tr>
							<th>{all ? "grades" : "grades that differ"}</th>
							<td>{props.names.a}</td>
							<td>{props.names.b}</td>
						</tr>
					</thead>
					<tbody>
						{shown.map((row) => (
							<tr key={row.name} className={row.b === row.a ? "is-same" : ""}>
								<th>{row.name}</th>
								<td
									className={row.b !== undefined && row.a > row.b ? "hi" : ""}
								>
									{row.a}
								</td>
								<td
									className={row.b !== undefined && row.b > row.a ? "hi" : ""}
								>
									{row.b}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
			{differ.length < rows.length && (
				<button type="button" className="cp-link" onClick={() => setAll(!all)}>
					{all ? "only those that differ" : "all criteria"}
				</button>
			)}
		</div>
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
			{props.pair.result && <JudgeLine {...props} />}
			<div className={sources ? "cp-beside" : undefined}>
				<Answers {...props} />
				{sources && props.facts && (
					<aside className="cp-sources">
						<CaseSources facts={props.facts} />
					</aside>
				)}
			</div>
			<div className="cp-under">
				{props.pair.result && <Grades pair={props.pair} names={names} />}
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
