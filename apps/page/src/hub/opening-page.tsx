// What the index answers at once for a project whose bench is stopped (prototype index-opening): its name and folder at
// the first paint, while its bench starts (begun by this page's POST: no GET starts anything, T98); then on to the bench's page, the link's place kept; or why it could not.
import type { OpeningProject, OpenState } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { Pulse } from "../lib/pulse";
import { IndexHead } from "./index-head";
import "./index-page.css";
import "./opening-page.css";

/** How often the index is asked, and how long it may not answer before the page says so. */
const ASK_MS = 500;
const UNREACHABLE_MS = 3_000;
/** From then on the seconds are said. */
const SLOW_MS = 10_000;

export type Shown =
	| { starting: true }
	| { url: string }
	| { failed: string; next?: string; lost?: true };

const LOST: Shown = {
	lost: true,
	failed: "the index stopped answering",
	next: "open it again from the project",
};

/** What the page shows of an answer: a start the index lost is said as such. */
const shownOf = (state: OpenState): Shown =>
	"notFound" in state
		? { failed: state.notFound, next: "open it again from the index" }
		: "url" in state
			? state
			: "failed" in state
				? state
				: { starting: true };

/** The state in one line: a bench's own reason after "could not start". */
const lineOf = (shown: Shown): string =>
	"starting" in shown
		? "starting its bench"
		: "url" in shown
			? "its bench answers: opening it"
			: "lost" in shown
				? shown.failed
				: `could not start: ${shown.failed}`;

export function OpeningPage(props: { project: OpeningProject }) {
	const { project } = props;
	const [shown, setShown] = useState<Shown>({ starting: true });
	const [now, setNow] = useState(Date.now());
	const isStarting = "starting" in shown;
	useEffect(() => {
		if (!isStarting) return;
		let answered = Date.now();
		// the first ask begins the start (or joins the one under way); the next ones only read how it goes
		let isBegun = false;
		const ask = async () => {
			setNow(Date.now());
			const asked = Date.now();
			const state = await fetch(
				`/api/open/${encodeURIComponent(project.key)}`,
				{
					signal: AbortSignal.timeout(UNREACHABLE_MS),
					...(!isBegun && {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: "{}",
					}),
				},
			)
				.then((answer) => answer.json() as Promise<OpenState>)
				.catch(() => undefined);
			if (state) {
				answered = asked;
				isBegun = true;
			}
			const isOver =
				asked - answered > UNREACHABLE_MS ||
				asked - Date.parse(project.since) > project.limitMs;
			const next = state ? shownOf(state) : undefined;
			if (next && !("starting" in next)) setShown(next);
			else if (isOver) setShown(LOST);
		};
		void ask();
		const timer = setInterval(ask, ASK_MS);
		return () => clearInterval(timer);
	}, [isStarting, project]);
	useEffect(() => {
		// on to its page, the link's place with it; Back comes to the index
		if ("url" in shown) location.replace(shown.url + location.hash);
	}, [shown]);
	return (
		<main className="hubidx" data-component="OpeningPage">
			<IndexHead linksHome />
			<OpeningShown project={project} shown={shown} now={now} />
		</main>
	);
}

/** The page in one state: the project, the mark, the line, and what to do once it failed. */
export function OpeningShown(props: {
	project: OpeningProject;
	shown: Shown;
	now: number;
}) {
	const { project, shown, now } = props;
	const isStarting = "starting" in shown;
	const seconds = Math.floor((now - Date.parse(project.since)) / 1000);
	return (
		<section className="opening" data-component="OpeningState">
			<div className="name">
				<span className="mark">
					{isStarting ? (
						<Pulse waits beat={0} title="its bench is starting" />
					) : "url" in shown ? (
						<i className="dot" title="its bench answers" />
					) : (
						<i className="dot err" title="its bench could not start" />
					)}
				</span>
				<span>{project.name}</span>
			</div>
			<div
				className={"failed" in shown ? "line err" : "line"}
				data-testid="opening-line"
			>
				<span aria-live="polite">{lineOf(shown)}</span>
				{isStarting && now - Date.parse(project.since) > SLOW_MS && (
					<span className="secs"> · {seconds} s</span>
				)}
			</div>
			<div className="folder" title="the project's folder">
				{project.folder}
			</div>
			{"failed" in shown && shown.next && (
				<div className="next" data-testid="opening-next">
					{shown.next}
				</div>
			)}
		</section>
	);
}
