// One answer (prototype `Answer`): JSON in the page's viewer, a tool call as its name and its input, anything else as
// its words; each of its parts, in order.
import type { LabAnswer, LabAnswerPart } from "@graph-bench/contracts";
import { memo, useState } from "react";
import { dollarsOf, tokensOf } from "../lib/amount-words";
import { copyText, JsonViewer } from "../lib/json-viewer";
import { piecesOf } from "../lib/read-json";

/** The object or list a text is, fenced or not; undefined when it is words. */
export const jsonOf = (text: string): unknown => {
	const [one, more] = piecesOf(text);
	return one && !more && "json" in one ? one.json : undefined;
};

/** Every object and list of a value to a depth, by the viewer's paths. */
export function pathsTo(value: unknown, depth: number, path = ""): string[] {
	if (value === null || typeof value !== "object") return [];
	const inner =
		depth > 0
			? Object.entries(value).flatMap(([key, item]) =>
					pathsTo(
						item,
						depth - 1,
						Array.isArray(value)
							? `${path}[${key}]`
							: path
								? `${path}.${key}`
								: key,
					),
				)
			: [];
	return [path, ...inner];
}

/** `41 s · $0.0012 · 118 tokens out`, what of them is known. */
export function factsOf(answer: LabAnswer): string {
	const { tookMs, cost, tokensOut } = answer;
	const seconds =
		tookMs === undefined
			? undefined
			: tookMs < 1_000
				? (tookMs / 1000).toFixed(1)
				: String(Math.round(tookMs / 1000));
	return [
		seconds && `${seconds} s`,
		cost !== undefined && dollarsOf(cost),
		tokensOut !== undefined && `${tokensOf(tokensOut)} tokens out`,
	]
		.filter(Boolean)
		.join(" · ");
}

/** What of the Run a failure left unsent. */
export const notSentWords = (count: number | undefined): string | undefined =>
	count
		? count === 1
			? "the other one was not sent"
			: `the other ${count} were not sent`
		: undefined;

/** A part as it was received. */
const receivedOf = (part: LabAnswerPart): string =>
	part.type === "tool_use"
		? JSON.stringify({ name: part.name, input: part.input })
		: part.text;

interface Folding {
	open: ReadonlySet<string>;
	onToggle: (path: string, open: boolean) => void;
}

function Part(props: { part: LabAnswerPart; raw: boolean } & Folding) {
	const { part, raw, open, onToggle } = props;
	const tree = (value: unknown) => (
		<JsonViewer
			value={value}
			path=""
			whole
			toolbar={false}
			openPaths={open}
			onToggle={onToggle}
		/>
	);
	if (part.type === "tool_use")
		return (
			<div className="clab-part">
				<p className="clab-tool">tool_use · {part.name}</p>
				{raw ? <pre>{JSON.stringify(part.input)}</pre> : tree(part.input)}
			</div>
		);
	const json = raw || part.type === "thinking" ? undefined : jsonOf(part.text);
	return (
		<div className="clab-part">
			{part.type === "thinking" && <p className="clab-tool">thinking</p>}
			{raw ? (
				<pre>{part.text}</pre>
			) : json === undefined ? (
				<pre className="words">{part.text}</pre>
			) : (
				tree(json)
			)}
		</div>
	);
}

export const AnswerCard = memo(
	function AnswerCard(props: { answer: LabAnswer; raw: boolean } & Folding) {
		const { answer } = props;
		const [copied, setCopied] = useState(false);
		return (
			<article className="clab-ans" data-component="Answer">
				<header>
					<b>{answer.name}</b>
					<span>{factsOf(answer)}</span>
					{answer.parts.length > 0 && (
						<button
							type="button"
							className="showall"
							onClick={async () =>
								setCopied(
									await copyText(answer.parts.map(receivedOf).join("\n\n")),
								)
							}
						>
							{copied ? "copied" : "copy"}
						</button>
					)}
				</header>
				{answer.parts.map((part, at) => (
					<Part
						// biome-ignore lint/suspicious/noArrayIndexKey: an answer's parts are its order.
						key={at}
						part={part}
						raw={props.raw}
						open={props.open}
						onToggle={props.onToggle}
					/>
				))}
				{answer.status === "failed" ? (
					<p className="clab-none failed">
						{["failed", answer.error, notSentWords(answer.notSent)]
							.filter(Boolean)
							.join(" · ")}
					</p>
				) : answer.status === "sending" ? (
					<p className="clab-none">answering…</p>
				) : null}
			</article>
		);
	},
	// the folding is the column's: an answer with no tree is not drawn again for it
	(was, now) =>
		was.answer === now.answer && was.raw === now.raw && was.open === now.open,
);
