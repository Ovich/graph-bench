// The index at http://localhost:4174 (index slice #1242 B2, prototype #1108 `index`): every project home on this
// machine, the app data's path and size, and "purge older than", for all projects or one; a dead home's Delete.
import type {
	ProjectEntry,
	ProjectsAnswer,
	PurgeOlderAnswer,
} from "@graph-bench/contracts";
import { useCallback, useEffect, useState } from "react";
import { useThemeToggle } from "../theme";
import { agoWords, cutoffOf, purgeWords, sizeWords } from "./index-words";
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
	const [choice, setChoice] = useState<"1d" | "1w" | "custom">("1d");
	const [count, setCount] = useState(36);
	const [unit, setUnit] = useState<"h" | "d">("h");
	const [results, setResults] = useState<Record<string, string>>({});
	const [busy, setBusy] = useState(false);
	const cutoff = cutoffOf(choice, count, unit);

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

	const purge = async (key?: string) => {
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
				<div className="hubpurge" data-component="purge-panel">
					<span className="f">older than</span>
					<select
						aria-label="older than"
						value={choice}
						onChange={(event) =>
							setChoice(event.target.value as "1d" | "1w" | "custom")
						}
					>
						<option value="1d">1 day</option>
						<option value="1w">1 week</option>
						<option value="custom">custom</option>
					</select>
					{choice === "custom" && (
						<>
							<input
								className="hubn"
								type="number"
								min={1}
								aria-label="how many"
								value={count}
								onChange={(event) => setCount(Number(event.target.value))}
							/>
							<select
								aria-label="unit"
								value={unit}
								onChange={(event) => setUnit(event.target.value as "h" | "d")}
							>
								<option value="h">h</option>
								<option value="d">d</option>
							</select>
						</>
					)}
					<button
						type="button"
						className="btn"
						disabled={busy}
						onClick={() => void purge()}
					>
						Purge all
					</button>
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
							cutoff={cutoff}
							busy={busy}
							result={results[entry.key]}
							onPurge={() => void purge(entry.key)}
							onDelete={() => void remove(entry.key)}
						/>
					))}
				</tbody>
			</table>
			{listing && listing.projects.length === 0 && (
				<p className="f">
					no project yet: <code>gbench &lt;url&gt;</code> in a project folder
					starts one
				</p>
			)}
			<footer className="hubf f" data-component="hub-footer">
				this machine only · nothing to sign in ·{" "}
				<span className="m">gbench projects</span> lists the same ·{" "}
				<span className="m">gbench purge --older-than 1d</span> purges one
				project · <span className="m">GBENCH_PORT</span> moves the port
			</footer>
		</div>
	);
}

function ProjectRow(props: {
	entry: ProjectEntry;
	cutoff: string;
	busy: boolean;
	result?: string;
	onPurge: () => void;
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
							<div className="f">localhost:{entry.port}/</div>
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
						className="lnk hubact"
						data-component="home-delete"
						title="removes the whole home folder: no bench can run there"
						disabled={props.busy}
						onClick={(event) => {
							event.stopPropagation();
							props.onDelete();
						}}
					>
						delete
					</button>
				) : (
					<button
						type="button"
						className="lnk hubact"
						data-component="project-purge"
						title={`purge this project's recordings older than ${props.cutoff}`}
						disabled={props.busy}
						onClick={(event) => {
							event.stopPropagation();
							props.onPurge();
						}}
					>
						purge
					</button>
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
