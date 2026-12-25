// The index's projects (T26, prototype page-truth "6 index"): one row per repository, its checkouts and folders as quiet
// lines under it, each with its own dot; a repository runs when any of its benches does. Its own header: Project, Budget,
// Last run, Experiments, On disk; never the experiments' columns.
import type { ProjectEntry, ProjectsExperiments } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { budgetOf } from "../lib/amount-words";
import { PathBreaks } from "../lib/path-breaks";
import { agoWords, sizeWords } from "./index-words";

/** One repository and the project homes that are its checkouts or its folders; the main checkout's first. */
interface RepositoryRow {
	repository: string;
	name: string;
	entries: ProjectEntry[];
}

/** No bench can run for it: its folder gone, or kept by a newer gbench. */
export const isOpenable = ({ folderGone, newer }: ProjectEntry) =>
	!folderGone && !newer;

export const isAtWork = (entry: ProjectEntry) =>
	entry.state === "running" && isOpenable(entry);

/** What a project's link says: it leaves the index for the project's own bench, on its own port (T127 round 2). */
const OPENS_WORDS =
	"opens the project's own bench, on its own port (started first when it is stopped)";

/** Opening it starts its bench when it is stopped. */
const openPathOf = ({ key }: ProjectEntry) =>
	`/open/${encodeURIComponent(key)}`;

/** The projects by repository, at work first, then by their newest run; a project with no record is its own row. */
export function repositoriesOf(
	projects: readonly ProjectEntry[],
): RepositoryRow[] {
	const newest = (entries: readonly ProjectEntry[]) =>
		entries
			.map(({ lastRun }) => lastRun?.startedAt ?? "")
			.sort()
			.at(-1) ?? "";
	return [...Map.groupBy(projects, (each) => each.repository ?? each.key)]
		.map(([repository, entries]) => ({
			repository,
			name: entries[0]?.name ?? repository,
			entries: entries.toSorted(
				(a, b) =>
					Number(b.folder === repository) - Number(a.folder === repository) ||
					(a.within ?? a.folder ?? "").localeCompare(
						b.within ?? b.folder ?? "",
					),
			),
		}))
		.sort(
			(a, b) =>
				Number(b.entries.some(isAtWork)) - Number(a.entries.some(isAtWork)) ||
				Number(a.entries.every((each) => each.folderGone)) -
					Number(b.entries.every((each) => each.folderGone)) ||
				newest(b.entries).localeCompare(newest(a.entries)),
		);
}

/** Where a checkout or folder is, inside its repository: its path there, else its whole folder. */
function placeOf(entry: ProjectEntry, repository: string): string {
	const folder = entry.folder ?? entry.key;
	return folder.startsWith(repository)
		? folder.slice(repository.length).replace(/^[\\/]/, "")
		: folder;
}

const stateWords = (entry: ProjectEntry) =>
	entry.newer
		? "kept by a newer gbench"
		: entry.folderGone
			? "folder gone"
			: isAtWork(entry)
				? entry.graphRunning
					? "a graph is at work"
					: "running"
				: "stopped";

/** What `gbench projects` says of a project with no run (V4-11). */
const NO_RUN = "no run";

/**
 * How many experiments these hold, and how many run: one not ended, where its own bench is up (F12). The records alone
 * never say it: a stopped bench's is not ended either.
 */
function experimentsWords(
	held: ProjectsExperiments,
	entries: readonly ProjectEntry[],
): string {
	const lines = entries.flatMap(({ key }) => held[key]?.experiments ?? []);
	const isAnyUnread = entries.some(
		({ key }) => held[key]?.unreadable?.experiments,
	);
	if (!lines.length) return isAnyUnread ? UNREAD : "none";
	const running = entries
		.filter(isAtWork)
		.flatMap(({ key }) => held[key]?.experiments ?? [])
		.filter(({ phase }) => phase === "running").length;
	return [
		lines.length,
		...(running ? [`${running} running`] : []),
		...(isAnyUnread ? [`others ${UNREAD}`] : []),
	].join(" · ");
}

/** What a row says of what its records would not give: never "none" nor "no budget" (F8). */
const UNREAD = "couldn't be read";

/** In cents; a spend under one is said so, never as none (F15). */
const spentOf = (dollars: number) =>
	dollars > 0 && dollars < 0.01 ? "< $0.01" : budgetOf(dollars);

function Budget({
	budget,
	isUnread,
}: {
	budget?: { spent: number; dollars: number };
	isUnread: boolean;
}) {
	if (!budget)
		return <span className="hubbudget">{isUnread ? UNREAD : "no budget"}</span>;
	const share =
		budget.dollars > 0 ? Math.min(1, budget.spent / budget.dollars) : 1;
	return (
		<span className="hubbudget" title="Spent of the project's budget">
			<i>
				<b style={{ width: `${Math.round(share * 100)}%` }} />
			</i>
			{spentOf(budget.spent)} of {budgetOf(budget.dollars)}
		</span>
	);
}

export function RepositoryList(props: {
	rows: readonly RepositoryRow[];
	experiments: ProjectsExperiments;
	/** What stands at the end of a checkout's line: its delete, a purge's result. */
	actionsOf: (entry: ProjectEntry) => ReactNode;
}) {
	return (
		<div className="hubrepos" data-component="ProjectList">
			<div className="hubrow hubhead">
				<span>Project</span>
				<span>Budget</span>
				<span>Last run</span>
				<span>Experiments</span>
				<span className="n">On disk</span>
			</div>
			{props.rows.map((row) => {
				const running = row.entries.filter(isAtWork);
				const opens = running[0] ?? row.entries.find(isOpenable);
				const last = row.entries
					.map(({ lastRun }) => lastRun?.startedAt ?? "")
					.sort()
					.at(-1);
				const budget = row.entries
					.map(({ key }) => props.experiments[key]?.budget)
					.find(Boolean);
				const isOne = row.entries.length === 1;
				return (
					<div
						key={row.repository}
						className="hubrepo"
						data-testid="repository-row"
					>
						<div className="hubrow">
							<span className="hubname">
								<i
									className={running.length ? "dot" : "dot off"}
									title={
										running.length
											? `running: ${running.map((each) => placeOf(each, row.repository) || "main").join(", ")}`
											: "no bench running; opening it starts one"
									}
								/>
								{opens ? (
									<a href={openPathOf(opens)} title={OPENS_WORDS}>
										{row.name}
									</a>
								) : (
									<span>{row.name}</span>
								)}
								<span className="hubwithin">
									<PathBreaks path={row.repository} />
								</span>
								{isOne && (
									<span className="hubstate">
										{stateWords(row.entries[0] as ProjectEntry)}
									</span>
								)}
							</span>
							<span>
								<Budget
									budget={budget}
									isUnread={row.entries.some(
										({ key }) => props.experiments[key]?.unreadable?.budget,
									)}
								/>
							</span>
							<span>{last ? agoWords(last) : NO_RUN}</span>
							<span>{experimentsWords(props.experiments, row.entries)}</span>
							<span className="n">
								{isOne && props.actionsOf(row.entries[0] as ProjectEntry)}
								{sizeWords(
									row.entries.reduce((sum, { bytes }) => sum + bytes, 0),
								)}
							</span>
						</div>
						{!isOne &&
							row.entries.map((entry) => (
								<div
									key={entry.key}
									className="hubrow hubsub"
									data-testid="checkout-line"
								>
									<span className="hubname">
										<i
											className={isAtWork(entry) ? "dot" : "dot off"}
											title={stateWords(entry)}
										/>
										{isOpenable(entry) ? (
											<a
												href={openPathOf(entry)}
												className="mono"
												title={OPENS_WORDS}
											>
												{placeOf(entry, row.repository) || "main"}
											</a>
										) : (
											<span className="mono">
												{placeOf(entry, row.repository) || "main"}
											</span>
										)}
										<span className="hubstate">{stateWords(entry)}</span>
									</span>
									<span>
										{props.experiments[entry.key]?.unreadable?.budget && UNREAD}
									</span>
									<span>
										{entry.lastRun ? agoWords(entry.lastRun.startedAt) : NO_RUN}
									</span>
									<span>{experimentsWords(props.experiments, [entry])}</span>
									<span className="n">
										{props.actionsOf(entry)}
										{sizeWords(entry.bytes)}
									</span>
								</div>
							))}
					</div>
				);
			})}
		</div>
	);
}
