// What changed between the two sides (prototype `DiffSummary`, `DiffBlock`): the version's code against the original,
// its files counted then each file's hunks; and each model call's context, the first version's request beside the second's.
import type { ComparedVersion, VersionDiff } from "@graph-bench/contracts";
import { type DiffLine, lineDiffOf } from "../lib/line-diff";

const shortCommit = (commit: string) => commit.slice(0, 7);

/** `3 files +38 −13`. */
function countWords(files: ComparedVersion["changes"]): string {
	const added = files.reduce((sum, each) => sum + each.added, 0);
	const removed = files.reduce((sum, each) => sum + each.removed, 0);
	return `${files.length} ${files.length === 1 ? "file" : "files"} +${added} −${removed}`;
}

/** The version's files against the original, counted. */
export function DiffSummary(props: {
	version: ComparedVersion;
	original?: ComparedVersion;
}) {
	const { version, original } = props;
	return (
		<div
			className="xd-diffsum"
			data-component="DiffSummary"
			title={
				original
					? `git diff ${shortCommit(original.commit)}..${shortCommit(version.commit)} --stat`
					: undefined
			}
		>
			<span className="faint">
				{version.name} vs original
				{original ? ` ${shortCommit(original.commit)}` : ""} ·{" "}
				{countWords(version.changes)}
			</span>
			{version.changes.map((each) => (
				<div key={each.path}>
					<span className="f">{each.path}</span>
					<span className="p">+{each.added}</span>
					<span className="m">−{each.removed}</span>
				</div>
			))}
		</div>
	);
}

/** How one diff line is drawn: added, removed, a hunk's head, or kept. */
const lineClassOf = (text: string): string => {
	if (text.startsWith("@@")) return "hn";
	if (text.startsWith("+")) return "a";
	if (text.startsWith("-")) return "d";
	return "";
};

/** Each file's hunks as `git diff` gave them. */
export function DiffBlock(props: { diff: VersionDiff }) {
	const { diff } = props;
	return (
		<details className="xd-codediff" data-component="DiffBlock" open>
			<summary>
				<span>Code</span>
				<span className="faint">
					{diff.version} vs {diff.against} ·{" "}
					{diff.files.length === 1 ? "1 file" : `${diff.files.length} files`}
				</span>
			</summary>
			{diff.files.map((file) => (
				<div className="df" key={file.path}>
					<div className="df-file">
						<span>{file.path}</span>
						<span>
							<span className="ok-t">+{file.added}</span>{" "}
							<span className="err-t">−{file.removed}</span>
						</span>
					</div>
					{file.hunks ? (
						<pre>
							{file.hunks
								.replace(/\n$/, "")
								.split("\n")
								.map((line, at) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: a hunk's lines never move
									<span key={at} className={lineClassOf(line)}>
										{line || " "}
									</span>
								))}
						</pre>
					) : (
						<pre>
							<span className="fold">past what the page is sent</span>
						</pre>
					)}
				</div>
			))}
			{diff.cut && (
				<pre>
					<span className="fold">
						the diff is longer than the page is sent: git diff shows it whole
					</span>
				</pre>
			)}
		</details>
	);
}

/** Kept lines around a change; a longer run of kept lines is folded. */
const CONTEXT_KEPT = 2;

type ShownLine = DiffLine | { fold: number };

/** The diff with each long run of kept lines folded to its count. */
export function foldedLines(lines: readonly DiffLine[]): ShownLine[] {
	const isNear = (at: number) =>
		lines
			.slice(Math.max(0, at - CONTEXT_KEPT), at + CONTEXT_KEPT + 1)
			.some((each) => each.sign !== " ");
	const shown: ShownLine[] = [];
	lines.forEach((line, at) => {
		if (line.sign !== " " || isNear(at)) {
			shown.push(line);
			return;
		}
		const last = shown.at(-1);
		if (last && "fold" in last) last.fold += 1;
		else shown.push({ fold: 1 });
	});
	return shown;
}

/** A request as text, the same form on both sides so a diff says only what changed. */
export const requestText = (request: unknown): string =>
	typeof request === "string"
		? request
		: JSON.stringify(request ?? null, null, 2);

/** The changed lines of two requests, folded; how many lines changed. */
export function contextChangeOf(
	before: unknown,
	after: unknown,
): { lines: ShownLine[]; changed: number; added: number; removed: number } {
	const diff = lineDiffOf(requestText(before), requestText(after));
	const added = diff.filter((each) => each.sign === "+").length;
	const removed = diff.filter((each) => each.sign === "-").length;
	return { lines: foldedLines(diff), changed: added + removed, added, removed };
}

export function FoldedDiff(props: { lines: ShownLine[] }) {
	return (
		<pre>
			{props.lines.map((line, at) =>
				"fold" in line ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines never move
					<span key={at} className="fold">
						⋯ {line.fold} unchanged {line.fold === 1 ? "line" : "lines"}
					</span>
				) : (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines never move
						key={at}
						className={line.sign === "+" ? "a" : line.sign === "-" ? "d" : ""}
					>
						{line.sign} {line.text}
					</span>
				),
			)}
		</pre>
	);
}
