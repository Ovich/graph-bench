// The index at http://localhost:4174: every project on this machine, the ones at work first, then by their newest run, each
// with its budget and its experiments. A project's name opens it, an experiment's line opens it there. What the bench keeps
// on disk, and clearing it, stands under the projects: asked for rarely.
import type {
	ProjectEntry,
	ProjectsAnswer,
	ProjectsExperiments,
	PurgeOlderAnswer,
} from "@graph-bench/contracts";
import { useCallback, useEffect, useState } from "react";
import { type ListedProject, ProjectList } from "../experiment";
import { useThemeToggle } from "../theme";
import { agoWords, projectWords, purgeWords, sizeWords } from "./index-words";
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
	const [experiments, setExperiments] = useState<ProjectsExperiments>({});
	const [failed, setFailed] = useState<string | null>(null);
	const [results, setResults] = useState<Record<string, string>>({});
	const [busy, setBusy] = useState(false);
	const [asked, setAsked] = useState<Confirming | null>(null);
	const closeAsked = useCallback(() => setAsked(null), []);

	const load = useCallback(async () => {
		try {
			const [projects, held] = await Promise.all(
				["/api/projects", "/api/experiments"].map(async (path) =>
					(await fetch(path)).json(),
				),
			);
			setListing(projects as ProjectsAnswer);
			setExperiments(held as ProjectsExperiments);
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
			title: `Clear recordings older than ${words} in ${entry ? projectWords(entry) : `all ${purgeable} projects`}?`,
			body: `${entry ? `${entry.folder ?? entry.key}, ${sizeWords(entry.bytes)} on disk. Its` : `${sizeWords(listing?.totalBytes ?? 0)} on disk. Their`} runs, calls, states and labs older than that go; the open recording stays. This cannot be undone.`,
			ok: "Clear",
			run: () => void purge(cutoff, entry?.key),
		});
	};

	const askDelete = (entry: ProjectEntry) =>
		setAsked({
			title: `Delete everything of ${projectWords(entry)}?`,
			body: "Its whole home folder goes: no bench can run there, its folder is gone. This cannot be undone.",
			ok: "Delete",
			run: () => void remove(entry.key),
		});

	const note = goneNote();
	const isAtWork = (entry: ProjectEntry) =>
		entry.state === "running" && isOpenable(entry);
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
			{!listing && !failed && (
				<p className="f" data-testid="index-loading">
					Reading the projects…
				</p>
			)}
			{listing && listing.projects.length === 0 && (
				<p className="f">
					No project yet. One appears here once an agent starts the bench in its
					folder.
				</p>
			)}
			{listing && listing.projects.length > 0 && (
				<ProjectList
					projects={projects.map(
						(entry): ListedProject => ({
							key: entry.key,
							name: <ProjectName entry={entry} />,
							...experimentsOf(experiments, entry),
							aside: (
								<ProjectFacts
									entry={entry}
									busy={busy}
									result={results[entry.key]}
									onDelete={() => askDelete(entry)}
								/>
							),
						}),
					)}
					rowOf={(key, n) => {
						const entry = projects.find((each) => each.key === key);
						return entry && isOpenable(entry)
							? { href: `${openPathOf(entry)}#exp:${n}` }
							: {};
					}}
				/>
			)}
			{listing && listing.projects.length > 0 && (
				<section className="hubclean" id="on-disk" data-component="app-data">
					<b>{sizeWords(listing.totalBytes)}</b> on disk in{" "}
					<code>{listing.home}</code>
					<PurgeControl
						projects={listing.projects.filter(isOpenable)}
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

/** Opening it starts its bench when it is stopped. */
const openPathOf = ({ key }: ProjectEntry) =>
	`/open/${encodeURIComponent(key)}`;

const isOpenable = ({ folderGone, newer }: ProjectEntry) =>
	!folderGone && !newer;

const experimentsOf = (
	held: ProjectsExperiments,
	{ key }: ProjectEntry,
): Pick<ListedProject, "experiments" | "budget"> =>
	held[key] ?? { experiments: [] };

/** Its name, the way in, and what it is doing. */
function ProjectName({ entry }: { entry: ProjectEntry }) {
	const isRunning = isOpenable(entry) && entry.state === "running";
	const kind = entry.kind === "app" ? "an app, no Agent Server" : undefined;
	const state = entry.newer
		? "kept by a newer gbench"
		: entry.folderGone
			? "folder gone"
			: isRunning
				? entry.graphRunning
					? "a graph is at work"
					: "running"
				: "stopped; opening it starts it";
	return (
		<span className="hubname" data-component="project-name">
			<i className={isRunning ? "dot" : "dot off"} title={state} />
			{isOpenable(entry) ? (
				<a
					href={openPathOf(entry)}
					title={[entry.folder, kind, entry.port && `localhost:${entry.port}`]
						.filter(Boolean)
						.join("\n")}
				>
					{entry.name}
				</a>
			) : (
				<span title={entry.folder ?? undefined}>{entry.name}</span>
			)}
			{entry.within && (
				<span className="hubwithin" data-testid="project-within">
					{entry.within}
				</span>
			)}
		</span>
	);
}

/** Its last run and its size, at the end of its band; a project whose folder is gone can only be deleted. */
function ProjectFacts(props: {
	entry: ProjectEntry;
	busy: boolean;
	result?: string;
	onDelete: () => void;
}) {
	const { entry } = props;
	const { lastRun } = entry;
	return (
		<>
			{props.result && (
				<span className="hubres" data-component="purge-result">
					{props.result}
				</span>
			)}
			{entry.newer && <span>kept by a newer gbench</span>}
			{entry.folderGone && !entry.newer && (
				<>
					<span>folder gone</span>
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
				</>
			)}
			{lastRun && (
				<span
					data-component="project-last-run"
					title={`${lastRun.graph}/${lastRun.run} · ${
						lastRun.status === "unknown"
							? "the bench stopped while it ran: how it ended is not known"
							: lastRun.status
					}`}
				>
					last run {agoWords(lastRun.startedAt)}
				</span>
			)}
			<span data-component="project-size" title={runsWords(entry.runs)}>
				{sizeWords(entry.bytes)}
			</span>
		</>
	);
}

const runsWords = (runs: number) =>
	`${runs} ${runs === 1 ? "run" : "runs"} kept`;
