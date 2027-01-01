// The notes agents left about graph-bench itself (prototype `2027-01-01-feedback`), by day, the newest first, the closed
// ones folded. The page changes none: its one button copies a line for the person's agent.
import {
	type FeedbackNote,
	type FeedbackNotes,
	LEFT_OUT_MARK,
} from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { copyText } from "../lib/json-viewer";
import { Loading } from "../lib/loading";
import { dayOf, localTimeOf, wholeMomentOf } from "../lib/local-time";
import { ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import "./feedback.css";

export function FeedbackPage(props: { liveSeq: number }) {
	const { reading, retry } = useRetriedRead<FeedbackNotes>(
		"/api/feedback",
		props.liveSeq,
	);
	return (
		<div className="fb" data-component="FeedbackPage" data-testid="feedback">
			<header className="fb-crumbs">
				<b>Agent feedback</b>
				<span className="end">
					on graph-bench itself · kept on this computer
				</span>
			</header>
			{!reading ? (
				<Loading what="reading the notes…" />
			) : "problem" in reading ? (
				<ReadProblem
					testId="feedback-problem"
					what="Agent feedback"
					problem={reading.problem}
					onRetry={retry}
				/>
			) : (
				<Notes notes={reading.value.notes} />
			)}
		</div>
	);
}

export function Notes({ notes }: FeedbackNotes) {
	if (!notes.length)
		return (
			<div className="fb-empty" data-testid="feedback-empty">
				<b>No note yet</b>
				<span>agents leave one when graph-bench gets in their way</span>
			</div>
		);
	const closed = notes.filter((note) => note.closed);
	return (
		<div className="fb-in">
			<ByDay notes={notes.filter((note) => !note.closed)} />
			{closed.length > 0 && (
				<details data-component="ClosedNotes" data-testid="feedback-closed">
					<summary>{closed.length} closed</summary>
					<ByDay notes={closed} />
				</details>
			)}
		</div>
	);
}

const ByDay = ({ notes }: FeedbackNotes) =>
	[...Map.groupBy(notes, (note) => dayOf(note.at))].map(([day, its]) => (
		<section key={day}>
			<h2 className="fb-day">{day}</h2>
			<ol>
				{its.map((note) => (
					<Note key={note.n} note={note} />
				))}
			</ol>
		</section>
	));

function Note({ note }: { note: FeedbackNote }) {
	return (
		<li
			className="fb-note"
			data-component="FeedbackNote"
			data-testid={`feedback-${note.n}`}
		>
			<div className="fb-meta">
				<span className={`fb-kind ${note.kind}`}>{note.kind}</span>
				<span>#{note.n}</span>
				{note.verb && <code>gbench {note.verb}</code>}
				<span className="end" title={wholeMomentOf(note.at)}>
					{note.version} · {localTimeOf(note.at, "minutes")}
				</span>
			</div>
			<p>
				<WithLeftOut text={note.text} />
			</p>
			{note.closed ? (
				<div className="fb-closed">
					<WithLeftOut text={note.closed.why} />
				</div>
			) : (
				<CopyReport n={note.n} />
			)}
		</li>
	);
}

/** What was left out, as the words that stand for it, told from the note's own. */
const WithLeftOut = ({ text }: { text: string }) =>
	// split at a mark whose words are captured: they are every second piece
	text.split(LEFT_OUT_MARK).map((piece, at) =>
		at % 2 ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: a note's text never changes
			<i className="fb-left" key={at}>
				{piece}
			</i>
		) : (
			piece
		),
	);

const SAID_MS = 1_500;

function CopyReport({ n }: { n: number }) {
	const line = `gbench feedback report ${n}`;
	const [said, setSaid] = useState<string>();
	useEffect(() => {
		if (!said) return;
		const timer = setTimeout(setSaid, SAID_MS, undefined);
		return () => clearTimeout(timer);
	}, [said]);
	return (
		<button
			type="button"
			className="fb-copy"
			title="copy, then give it to your agent"
			onClick={async () =>
				setSaid(
					(await copyText(line))
						? "copied: give it to your agent"
						: "the browser refused the clipboard",
				)
			}
		>
			<svg
				width="16"
				height="16"
				viewBox="0 0 16 16"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.3"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
			>
				<rect x="5.5" y="5.5" width="8" height="8" rx="1" />
				<path d="M10.5 5.5v-3h-8v8h3" />
			</svg>
			<code role="status">{said ?? line}</code>
		</button>
	);
}
