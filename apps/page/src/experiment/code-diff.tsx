// What changed between two sides: a version's code against the original, file by file; and each model call's context, the
// first side's request beside the second's.
import type { VersionDiff } from "@graph-bench/contracts";
import { type DiffLine, lineDiffOf } from "../lib/line-diff";

/** How one diff line is drawn: added, removed, a hunk's head, or kept. */
const lineClassOf = (text: string): string => {
	if (text.startsWith("@@")) return "hn";
	if (text.startsWith("+")) return "a";
	if (text.startsWith("-")) return "d";
	return "";
};

/** Each file's hunks as `git diff` gave them, the version against the original. */
export const CodeDiff = ({ diff }: { diff: VersionDiff }) => (
	<div className="xp-code" data-component="CodeDiff">
		{diff.files.map((file) => (
			<div key={file.path}>
				<div className="xp-file">
					<span>{file.path}</span>
					<span className="xp-ok">+{file.added}</span>
					<span className="xp-err">−{file.removed}</span>
				</div>
				<pre>
					{file.hunks ? (
						file.hunks
							.replace(/\n$/, "")
							.split("\n")
							.map((line, at) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a hunk's lines never move
								<span key={at} className={lineClassOf(line)}>
									{line || " "}
								</span>
							))
					) : (
						<span className="fold">past what the page is sent</span>
					)}
				</pre>
			</div>
		))}
		{diff.cut && (
			<pre>
				<span className="fold">
					the diff is longer than the page is sent: git diff shows it whole
				</span>
			</pre>
		)}
	</div>
);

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
): {
	lines: ShownLine[];
	/** Every line, nothing folded: what is copied. */
	whole: readonly DiffLine[];
	changed: number;
	added: number;
	removed: number;
} {
	const diff = lineDiffOf(requestText(before), requestText(after));
	const added = diff.filter((each) => each.sign === "+").length;
	const removed = diff.filter((each) => each.sign === "-").length;
	return {
		lines: foldedLines(diff),
		whole: diff,
		changed: added + removed,
		added,
		removed,
	};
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
