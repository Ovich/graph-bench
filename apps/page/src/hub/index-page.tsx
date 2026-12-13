// The index at http://localhost:4174: every project on this machine, the ones at work first, then by their newest run. A
// line opens its project. What the bench keeps on disk, and clearing it, stands under the projects: asked for rarely.
import type {
	ProjectEntry,
	ProjectsAnswer,
	PurgeOlderAnswer,
} from "@graph-bench/contracts";
import { useCallback, useEffect, useState } from "react";
import { useThemeToggle } from "../theme";
import { agoWords, purgeWords, sizeWords } from "./index-words";
import { type Confirming, PurgeConfirm } from "./purge-confirm";
import { PurgeControl } from "./purge-control";
import "./index-page.css";

const REFRESH_MS = 15_000;

async function postJson(path: string, body: unknown): Promise<unknown> {
	const response = await fetch(path, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!response.ok) throw new Error(await response.text());
	return response.json();
}

function goneNote(): string | null {
	const note = new URLSearchParams(location.search).get("note");
	return note?.startsWith("folder-gone:")
		? `the folder of ${note.slice("folder-gone:".length)} is gone: no bench can run there; delete its home below`
		: null;
}

export function IndexPage() {
	const { theme, toggleTheme } = useThemeToggle();
	const [listing, setListing] = useState<ProjectsAnswer | null>(null);
	const [failed, setFailed] = useState<string | null>(null);
	const [results, setResults] = useState<Record<string, string>>({});
	const [busy, setBusy] = useState(false);
	const [asked, setAsked] = useState<Confirming | null>(null);
	const closeAsked = useCallback(() => setAsked(null), []);

	const load = useCallback(async () => {
		try {
			const response = await fetch("/api/projects");
			setListing((await response.json()) as ProjectsAnswer);
			setFailed(null);
		} catch (error) {
			setFailed(error instanceof Error ? error.message : String(error));
		}
	}, []);

	useEffect(() => {
		void load();
		const timer = setInterval(() => void load(), REFRESH_MS);
		return () => clearInterval(timer);
	}, [load]);

	const purge = async (cutoff: string, key?: string) => {
		setBusy(true);
		try {
			const answer = (await postJson("/api/purge", {
				olderThan: cutoff,
				...(key ? { key } : {}),
			})) as PurgeOlderAnswer;
			setResults((before) => ({ ...before, [key ?? "*"]: purgeWords(answer) }));
		} catch (error) {
			setResults((before) => ({
				...before,
				[key ?? "*"]: error instanceof Error ? error.message : String(error),
			}));
		} finally {
			setBusy(false);
			void load();
		}
	};

	const remove = async (key: string) => {
		setBusy(true);
		try {
			const outcome = (await postJson("/api/delete-home", { key })) as {
				bytesFreed: number;
			};
			setResults((before) => ({
				...before,
				"*": `deleted home ${key} · freed ${sizeWords(outcome.bytesFreed)}`,
			}));
		} catch (error) {
			setResults((before) => ({
				...before,
				[key]: error instanceof Error ? error.message : String(error),
			}));
		} finally {
			setBusy(false);
			void load();
		}
	};

	const askPurge = (cutoff: string, words: string, entry?: ProjectEntry) => {
		const purgeable =
			listing?.projects.filter((p) => !p.folderGone && !p.newer).length ?? 0;
		setAsked({
			title: `Clear recordings older than ${words} in ${entry ? entry.name : `all ${purgeable} projects`}?`,
			body: `${entry ? `${entry.folder ?? entry.key}, ${sizeWords(entry.bytes)} on disk. Its` : `${sizeWords(listing?.totalBytes ?? 0)} on disk. Their`} runs, calls, states, labs and experiments older than that go; the open recording stays. This cannot be undone.`,
			ok: "Clear",
			run: () => void purge(cutoff, entry?.key),
		});
	};

	const askDelete = (entry: ProjectEntry) =>
		setAsked({
			title: `Delete everything of ${entry.name}?`,
			body: "Its whole home folder goes: no bench can run there, its folder is gone. This cannot be undone.",
			ok: "Delete",
			run: () => void remove(entry.key),
		});

	const note = goneNote();
	const isAtWork = (entry: ProjectEntry) =>
		entry.state === "running" && !entry.folderGone && !entry.newer;
	const projects = [...(listing?.projects ?? [])].sort(
		(a, b) =>
			Number(isAtWork(b)) - Number(isAtWork(a)) ||
			Number(a.folderGone) - Number(b.folderGone) ||
			(b.lastRun?.startedAt ?? "").localeCompare(a.lastRun?.startedAt ?? ""),
	);
	const running = projects.filter(isAtWork);
	const busyGraphs = running.filter((entry) => entry.graphRunning).length;
	const gone = projects.filter((entry) => entry.folderGone).length;
	return (
		<div className="hubidx" data-component="hub-index">
			<header className="hubh" data-component="hub-header">
				<b>graph-bench</b>
				<span className="f">localhost:4174</span>
				<span className="hubsp" />
				<button
					type="button"
					className="theme"
					title="theme"
					onClick={toggleTheme}
				>
					{theme === "dark" ? "☀" : "☾"}
				</button>
			</header>
			{note && <div className="hubnote">{note}</div>}
			{failed && (
				<div className="hubnote">the index could not list: {failed}</div>
			)}
			{listing && (
				<p className="hubfacts">
					<b>{listing.projects.length}</b>{" "}
					{listing.projects.length === 1 ? "project" : "projects"}
					<span>
						<b>{running.length}</b> running
					</span>
					{busyGraphs > 0 && (
						<span>
							<b>{busyGraphs}</b> with a graph at work
						</span>
					)}
					<span>
						<button
							type="button"
							title="where it is, and clearing it"
							onClick={() =>
								document.getElementById("on-disk")?.scrollIntoView()
							}
						>
							<b>{sizeWords(listing.totalBytes)}</b> on disk
						</button>
					</span>
					{gone > 0 && (
						<span>
							<b>{gone}</b> whose folder is gone
						</span>
					)}
				</p>
			)}
			{listing && listing.projects.length === 0 ? (
				<p className="f">
					No project yet. One appears here once an agent starts the bench in its
					folder.
				</p>
			) : (
				// biome-ignore lint/a11y/useSemanticElements: a grid of divs, its columns set by CSS
				<div className="hubt" role="table" aria-label="projects">
					{/* biome-ignore lint/a11y/useSemanticElements: as the table */}
					{/* biome-ignore lint/a11y/useFocusableInteractive: a header row, not a control */}
					<div className="hubhead" role="row">
						<span>project</span>
						<span>last run</span>
						<span>status</span>
						<span className="r">runs</span>
						<span className="r">on disk</span>
						<span>folder</span>
						<span />
					</div>
					{projects.map((entry) => (
						<ProjectRow
							key={entry.key}
							entry={entry}
							busy={busy}
							result={results[entry.key]}
							onDelete={() => askDelete(entry)}
						/>
					))}
				</div>
			)}
			{listing && listing.projects.length > 0 && (
				<section className="hubclean" id="on-disk" data-component="app-data">
					<b>{sizeWords(listing.totalBytes)}</b> on disk in{" "}
					<code>{listing.home}</code>
					<PurgeControl
						projects={listing.projects.filter(
							(each) => !each.folderGone && !each.newer,
						)}
						busy={busy}
						onPurge={(cutoff, words, entry) => askPurge(cutoff, words, entry)}
					/>
					{results["*"] && (
						<span className="hubres" data-component="purge-result">
							{results["*"]}
						</span>
					)}
				</section>
			)}
			<footer className="hubf f" data-component="hub-footer">
				This machine only, nothing to sign in to. Your agents read the same
				projects. <code>GBENCH_PORT</code> moves the port.
			</footer>
			{asked && <PurgeConfirm asked={asked} onClose={closeAsked} />}
		</div>
	);
}

/** One project: the whole line is its link. */
function ProjectRow(props: {
	entry: ProjectEntry;
	busy: boolean;
	result?: string;
	onDelete: () => void;
}) {
	const { entry } = props;
	const dead = entry.folderGone || entry.newer;
	const running = !dead && entry.state === "running";
	const state = entry.newer
		? "kept by a newer gbench"
		: entry.folderGone
			? "folder gone"
			: running
				? entry.graphRunning
					? "a graph is at work"
					: "running"
				: "stopped; opening it starts it";
	return (
		// biome-ignore lint/a11y/useSemanticElements: as the table
		// biome-ignore lint/a11y/useFocusableInteractive: its name inside is the control
		<div
			className={dead ? "hubrow gone" : "hubrow"}
			role="row"
			data-component="project-row"
		>
			<span className="hubname">
				<i className={running ? "dot" : "dot off"} />
				{dead ? (
					<b>{entry.name}</b>
				) : (
					<a
						href={`/open/${encodeURIComponent(entry.key)}`}
						title={entry.port === null ? undefined : `localhost:${entry.port}`}
					>
						{entry.name}
					</a>
				)}
				<small data-component="project-state">{state}</small>
				{entry.kind === "app" && (
					<small data-component="project-kind">app</small>
				)}
			</span>
			<span
				className="hublast"
				data-component="project-last-run"
				title={
					entry.lastRun
						? `${entry.lastRun.graph}/${entry.lastRun.run}`
						: undefined
				}
			>
				{entry.lastRun ? (
					<>
						{agoWords(entry.lastRun.startedAt)}{" "}
						<code>
							{entry.lastRun.graph}/{entry.lastRun.run}
						</code>
					</>
				) : (
					<span className="f">none</span>
				)}
			</span>
			<span data-component="project-last-status">
				{entry.lastRun && (
					<span
						className={`pill s-${entry.lastRun.status}`}
						title={
							entry.lastRun.status === "unknown"
								? "the bench stopped while it ran: how it ended is not known"
								: undefined
						}
					>
						{entry.lastRun.status}
					</span>
				)}
			</span>
			<span className="r">{entry.runs}</span>
			<span className="r" data-component="project-size">
				{sizeWords(entry.bytes)}
			</span>
			<span className="hubfolder" title={entry.folder ?? undefined}>
				<bdi>{entry.folder ?? ""}</bdi>
			</span>
			<span className="r">
				{entry.folderGone && !entry.newer && (
					<button
						type="button"
						className="btn"
						data-component="home-delete"
						title="removes what the bench kept of it: no bench can run there"
						disabled={props.busy}
						onClick={props.onDelete}
					>
						Delete
					</button>
				)}
				{props.result && (
					<span className="hubres" data-component="purge-result">
						{props.result}
					</span>
				)}
			</span>
		</div>
	);
}
