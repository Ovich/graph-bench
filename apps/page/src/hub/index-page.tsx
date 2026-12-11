// The index at http://localhost:4174 (index slice #1242 B2, prototype #1108 `index`): every project home on this
// machine, the app data's path and size, and "purge older than", for all projects or one; a dead home's Delete.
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
			title: `Purge recordings older than ${words} in ${entry ? entry.name : `all ${purgeable} projects`}?`,
			body: "Their runs, calls, states, labs and experiments go; the open recording stays. This cannot be undone.",
			ok: "Purge",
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
	return (
		<div className="hubidx" data-component="hub-index">
			<header className="hubh" data-component="hub-header">
				<b>graph-bench</b>
				<span className="f">
					{location.host} · every project on this machine
				</span>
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
			<div className="hubtop">
				<div className="hubdata" data-component="app-data">
					<span className="f">app data</span>{" "}
					<code>{listing?.home ?? "…"}</code> <span className="f">·</span>{" "}
					<b>{listing ? sizeWords(listing.totalBytes) : "…"}</b> on disk{" "}
					<span className="f">
						· sizes read when this page loads, at most 30 s old
					</span>
				</div>
				<div className="huball">
					<PurgeControl
						label="Purge all"
						busy={busy}
						onPurge={(cutoff, words) => askPurge(cutoff, words)}
					/>
					{results["*"] && (
						<span className="hubres f" data-component="purge-result">
							{results["*"]}
						</span>
					)}
				</div>
			</div>
			<table className="hubt">
				<thead>
					<tr>
						<th>project</th>
						<th>bench</th>
						<th className="r">runs</th>
						<th className="r">size</th>
						<th>last run</th>
						<th>folder</th>
						<th />
					</tr>
				</thead>
				<tbody>
					{listing?.projects.map((entry) => (
						<ProjectRow
							key={entry.key}
							entry={entry}
							busy={busy}
							result={results[entry.key]}
							onPurge={(cutoff, words) => askPurge(cutoff, words, entry)}
							onDelete={() => askDelete(entry)}
						/>
					))}
				</tbody>
			</table>
			{listing && listing.projects.length === 0 && (
				<p className="f">
					no project yet: a project appears here once an agent starts the bench
					in its folder
				</p>
			)}
			<footer className="hubf f" data-component="hub-footer">
				this machine only · nothing to sign in · rows in a fixed order, by name
				· your agents read the same list ·{" "}
				<span className="m">GBENCH_PORT</span> moves the port
			</footer>
			{asked && <PurgeConfirm asked={asked} onClose={closeAsked} />}
		</div>
	);
}

function ProjectRow(props: {
	entry: ProjectEntry;
	busy: boolean;
	result?: string;
	onPurge: (cutoff: string, words: string) => void;
	onDelete: () => void;
}) {
	const { entry } = props;
	const dead = entry.folderGone || entry.newer;
	const open = () => {
		location.href = `/open/${encodeURIComponent(entry.key)}`;
	};
	return (
		<tr
			className={dead ? "hubrow hubgone" : "hubrow"}
			data-component="project-row"
			tabIndex={dead ? undefined : 0}
			onClick={dead ? undefined : open}
			onKeyDown={(event) => {
				if (!dead && event.key === "Enter") open();
			}}
		>
			<td>
				{dead ? (
					<b className="m">{entry.name}</b>
				) : (
					<>
						<a className="lnk" href={`/open/${encodeURIComponent(entry.key)}`}>
							<b>{entry.name}</b>
						</a>
						{entry.port !== null && (
							<div className="f">
								localhost:{entry.port}/
								{entry.kind && (
									<span data-component="project-kind">{` · ${entry.kind}`}</span>
								)}
							</div>
						)}
					</>
				)}
			</td>
			<td data-component="project-state" className={dead ? "f" : undefined}>
				{entry.newer ? (
					"from a newer gbench"
				) : entry.folderGone ? (
					"folder gone"
				) : entry.state === "running" ? (
					<>
						<span className="dot" /> running
						{entry.graphRunning ? " · a graph is running" : ""}
					</>
				) : (
					<>
						<span className="dot off" /> stopped{" "}
						<span className="f">· opening it starts it</span>
					</>
				)}
			</td>
			<td className="r">{entry.runs}</td>
			<td className="r" data-component="project-size">
				{sizeWords(entry.bytes)}
			</td>
			<td data-component="project-last-run">
				{entry.lastRun ? (
					<>
						{dead ? (
							<span>
								{entry.lastRun.graph}/{entry.lastRun.run}
							</span>
						) : (
							<a
								className="lnk"
								href={`/open/${encodeURIComponent(entry.key)}`}
								onClick={(event) => event.stopPropagation()}
							>
								{entry.lastRun.graph}/{entry.lastRun.run}
							</a>
						)}{" "}
						<span className="f">{agoWords(entry.lastRun.startedAt)}</span>
					</>
				) : (
					<span className="f">—</span>
				)}
			</td>
			<td className="f hubfolder">{entry.folder ?? "no instance record"}</td>
			<td className="r">
				{entry.newer ? (
					<span className="f">no purge</span>
				) : entry.folderGone ? (
					<button
						type="button"
						className="btn"
						data-component="home-delete"
						title="removes the whole home folder: no bench can run there"
						disabled={props.busy}
						onClick={(event) => {
							event.stopPropagation();
							props.onDelete();
						}}
					>
						Delete
					</button>
				) : (
					<PurgeControl
						label="Purge"
						busy={props.busy}
						onPurge={props.onPurge}
					/>
				)}
				{props.result && (
					<span className="hubres f" data-component="purge-result">
						{props.result}
					</span>
				)}
			</td>
		</tr>
	);
}
