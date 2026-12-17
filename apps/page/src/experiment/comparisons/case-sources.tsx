// A case's sources, read: each file under its title, JSON laid out and folded, text in paragraphs and lists.
import type { CaseFacts } from "@graph-bench/contracts";

export interface SourcePart {
	title: string;
	/** Laid out when it reads as JSON. */
	json?: string;
	text?: string;
}

/** `# name` lines open a part; what comes before the first one is a part without a title. */
export function sourceParts(source: string): SourcePart[] {
	const parts: SourcePart[] = [];
	const lines = source.replace(/\r\n/g, "\n").split("\n");
	let title = "";
	let body: string[] = [];
	const close = () => {
		const text = body.join("\n").trim();
		if (text || title) parts.push(partOf(title, text));
		body = [];
	};
	for (const line of lines) {
		const head = /^# (.+)$/.exec(line);
		if (head) {
			close();
			title = head[1]?.trim() ?? "";
		} else body.push(line);
	}
	close();
	return parts;
}

function partOf(title: string, text: string): SourcePart {
	if (/^[[{]/.test(text)) {
		try {
			return { title, json: JSON.stringify(JSON.parse(text), null, 2) };
		} catch {
			// not JSON after all: read as text
		}
	}
	return { title, text };
}

/** Text as paragraphs, `##` lines as small heads, `- ` lines as a list. */
function TextPart({ text }: { text: string }) {
	const blocks = text.split(/\n{2,}/);
	return (
		<>
			{blocks.map((block, index) => {
				const lines = block.split("\n");
				const key = `${index}`;
				if (lines.every((line) => /^\s*[-*] /.test(line)))
					return (
						<ul key={key}>
							{lines.map((line, at) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: lines keep their order.
								<li key={at}>{line.replace(/^\s*[-*] /, "")}</li>
							))}
						</ul>
					);
				const head = /^#{2,6} (.+)$/.exec(lines[0] ?? "");
				return (
					<div key={key}>
						{head && <h5>{head[1]}</h5>}
						<p>{(head ? lines.slice(1) : lines).join("\n")}</p>
					</div>
				);
			})}
		</>
	);
}

export function CaseSources({ facts }: { facts: CaseFacts }) {
	const parts = facts.source ? sourceParts(facts.source) : [];
	const earlier = facts.messages.slice(0, -1);
	return (
		<div className="cp-source-parts">
			{parts.map((part, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: parts keep their order.
				<details key={index} open>
					<summary>{part.title || "sources"}</summary>
					{part.json ? (
						<pre>{part.json}</pre>
					) : (
						<TextPart text={part.text ?? ""} />
					)}
				</details>
			))}
			{earlier.length > 0 && (
				<details>
					<summary>the request's earlier messages</summary>
					{earlier.map((message, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: messages keep their order.
						<p key={index}>
							<b>{message.role}</b> {message.text}
						</p>
					))}
				</details>
			)}
			{parts.length === 0 && earlier.length === 0 && (
				<p className="cp-none">no sources given for this case</p>
			)}
		</div>
	);
}
