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
import { IndexHead } from "./index-head";
import {
	listedAgeWords,
	projectWords,
	purgeWords,
	sizeWords,
} from "./index-words";
import { type Confirming, PurgeConfirm } from "./purge-confirm";
import { PurgeControl } from "./purge-control";
import {
	isAtWork,
	isOpenable,
	RepositoryList,
	repositoriesOf,
} from "./repository-list";
import "./index-page.css";
import { Loading } from "../lib/loading";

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
	const [listing, setListing] = useState<ProjectsAnswer | null>(null);
	const [readAt, setReadAt] = useState(0);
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
			setReadAt(Date.now());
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
			title: `Clear runs older than ${words} in ${entry ? projectWords(entry) : `all ${purgeable} projects`}?`,
			body: `${entry ? `${entry.folder ?? entry.key}, ${sizeWords(entry.bytes)} on disk. Its` : `${sizeWords(listing?.totalBytes ?? 0)} on disk. Their`} runs older than that go, with their calls, states and labs; a run that fills a case stays. This cannot be undone.`,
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
	const repositories = repositoriesOf(listing?.projects ?? []);
	// a repository runs when any of its benches does (T26)
	const running = repositories.filter(({ entries }) => entries.some(isAtWork));
	const busyGraphs = running.filter(({ entries }) =>
		entries.some((entry) => entry.graphRunning),
	).length;
	const gone = (listing?.projects ?? []).filter(
		(entry) => entry.folderGone,
	).length;
	return (
		<div className="hubidx" data-component="hub-index">
			<IndexHead />
			{note && <div className="hubnote">{note}</div>}
			{failed && (
				<div className="hubnote">the index could not list: {failed}</div>
			)}
			{listing && (
				<p className="hubfacts">
					<b>{repositories.length}</b>{" "}
					{repositories.length === 1 ? "project" : "projects"}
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
					<span className="f" title={listedAgeWords(readAt).title}>
						{listedAgeWords(readAt).words}
					</span>
				</p>
			)}
			{!listing && !failed && (
				<Loading testId="index-loading" what="reading the projects…" />
			)}
			{listing && listing.projects.length === 0 && (
				<p className="f">
					No project yet. One appears here once an agent starts the bench in its
					folder.
				</p>
			)}
			{listing && listing.projects.length > 0 && (
				<RepositoryList
					rows={repositories}
					experiments={experiments}
					actionsOf={(entry) => (
						<ProjectActions
							entry={entry}
							busy={busy}
							result={results[entry.key]}
							onDelete={() => askDelete(entry)}
						/>
					)}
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
				projects.
			</footer>
			{asked && <PurgeConfirm asked={asked} onClose={closeAsked} />}
		</div>
	);
}

/** What can be done with a project home at the end of its line: a purge's result; one whose folder is gone, its delete. */
function ProjectActions(props: {
	entry: ProjectEntry;
	busy: boolean;
	result?: string;
	onDelete: () => void;
}) {
	const { entry } = props;
	return (
		<>
			{props.result && (
				<span className="hubres" data-component="purge-result">
					{props.result}
				</span>
			)}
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
		</>
	);
}
