// A node's output as the person reads it: a messages list as a transcript (role, text, tool calls as chips, tool
// results folded), its raw JSON behind a toggle; plain text and a flat output's few texts as text; anything else structured,
// and JSON in a text, in the one JSON viewer the State and Calls tools have, with its folds, copy and raw. Never the stored shape first.
import { useState } from "react";
import { JsonViewer } from "../lib/json-viewer";
import { jsonInText } from "../lib/read-json";
import "./readable-output.css";

type Role = "user" | "assistant" | "system" | "tool";

type ToolCall = { name: string; args: string };

type ReadMessage = {
	role: Role;
	text: string;
	tools: ToolCall[];
	/** a tool result's tool, when the message answers one */
	toolName?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const ROLE_OF: Record<string, Role> = {
	human: "user",
	user: "user",
	humanmessage: "user",
	humanmessagechunk: "user",
	ai: "assistant",
	assistant: "assistant",
	aimessage: "assistant",
	aimessagechunk: "assistant",
	system: "system",
	systemmessage: "system",
	tool: "tool",
	toolmessage: "tool",
	function: "tool",
};

const argsOf = (value: unknown): string => {
	if (typeof value === "string") {
		try {
			return JSON.stringify(JSON.parse(value));
		} catch {
			return value;
		}
	}
	return JSON.stringify(value ?? {});
};

/** A LangChain message in any stored shape (plain, `{lc, id, kwargs}`, a role or a type), as role, text and tools. */
function messageOf(raw: unknown): ReadMessage | undefined {
	if (!isRecord(raw)) return undefined;
	const lcId = Array.isArray(raw.id) ? raw.id.at(-1) : undefined;
	const body = isRecord(raw.kwargs) && raw.lc ? raw.kwargs : raw;
	if (!("content" in body)) return undefined;
	const extra = isRecord(body.additional_kwargs) ? body.additional_kwargs : {};
	const roleWord = [
		body.role,
		body.type,
		typeof lcId === "string" ? lcId : undefined,
		extra.role,
		body.tool_call_id ? "tool" : undefined,
	].find((each) => typeof each === "string" && ROLE_OF[each.toLowerCase()]);
	const role: Role = roleWord
		? (ROLE_OF[String(roleWord).toLowerCase()] ?? "assistant")
		: "assistant";
	const texts: string[] = [];
	const tools: ToolCall[] = [];
	const content = body.content;
	if (typeof content === "string") texts.push(content);
	else if (Array.isArray(content))
		for (const part of content) {
			if (typeof part === "string") texts.push(part);
			else if (isRecord(part)) {
				if (part.type === "text" && typeof part.text === "string")
					texts.push(part.text);
				else if (part.type === "tool_use" || part.type === "function_call")
					tools.push({
						name: String(part.name ?? "tool"),
						args: argsOf(part.input ?? part.arguments),
					});
				else if (part.type === "tool_result")
					texts.push(
						typeof part.content === "string"
							? part.content
							: argsOf(part.content),
					);
			}
		}
	if (Array.isArray(body.tool_calls))
		for (const call of body.tool_calls)
			if (isRecord(call) && !tools.some((each) => each.name === call.name))
				tools.push({
					name: String(call.name ?? "tool"),
					args: argsOf(call.args),
				});
	return {
		role,
		text: texts.join("\n").trim(),
		tools,
		...(typeof body.name === "string" && role === "tool"
			? { toolName: body.name }
			: {}),
	};
}

/** A list read as messages when every item is one. */
function messagesOf(value: unknown): ReadMessage[] | undefined {
	if (!Array.isArray(value) || value.length === 0) return undefined;
	const read = value.map(messageOf);
	return read.every((each) => each !== undefined)
		? (read as ReadMessage[])
		: undefined;
}

function Transcript(props: { messages: ReadMessage[] }) {
	// an answer alone is read as it is: whose it is needs no word
	const isAlone = props.messages.length === 1;
	return (
		<div className="xd-chat" data-testid="transcript">
			{props.messages.map((each, at) =>
				each.role === "tool" ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: a sample's messages never move
					<details className="msg role-tool" key={at}>
						<summary>
							<span className="role">tool</span>
							{each.toolName ?? "result"}
						</summary>
						<div className="text">{each.text}</div>
					</details>
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: a sample's messages never move
					<div className={`msg role-${each.role}`} key={at}>
						{!(isAlone && each.role === "assistant") && (
							<span className="role">{each.role}</span>
						)}
						{each.text && <div className="text">{each.text}</div>}
						{each.tools.length > 0 && (
							<div className="tools">
								{each.tools.map((tool, n) =>
									tool.args.length > 140 ? (
										// biome-ignore lint/suspicious/noArrayIndexKey: a message's calls never move
										<details className="tool-call" key={n}>
											<summary>
												<code className="tool-name">{tool.name}</code>
												<code className="tool-args short">{tool.args}</code>
											</summary>
											<code className="tool-args">{tool.args}</code>
										</details>
									) : (
										// biome-ignore lint/suspicious/noArrayIndexKey: a message's calls never move
										<div className="tool-call" key={n}>
											<code className="tool-name">{tool.name}</code>
											<code className="tool-args">{tool.args}</code>
										</div>
									),
								)}
							</div>
						)}
					</div>
				),
			)}
		</div>
	);
}

/** The messages a value is, or holds under its one key: a conversation, read as one. */
function conversationIn(value: unknown): ReadMessage[] | undefined {
	const messages = messagesOf(value);
	if (messages) return messages;
	const message = messageOf(value);
	if (message) return [message];
	if (!isRecord(value)) return undefined;
	return Object.values(value).map(messagesOf).find(Boolean);
}

/** What a value holds beside its conversation, when it holds more: none for a conversation alone. */
function besideIt(value: unknown): Record<string, unknown> | undefined {
	if (!isRecord(value) || messagesOf(value) || messageOf(value))
		return undefined;
	const rest = Object.fromEntries(
		Object.entries(value).filter(([, each]) => !messagesOf(each)),
	);
	return Object.keys(rest).length ? rest : undefined;
}

/** A text this long is read as a paragraph, never in a tree's narrow value column (T50). */
const PROSE_LEAST = 60;

/** JSON a text is, or holds from a line of its own on: never a mark in brackets its words end on. */
const holdsJson = (text: string) =>
	/(^|\n)\s*[[{]/.test(text) && jsonInText(text) !== null;

const isNesting = (value: unknown) =>
	typeof value === "object" && value !== null && Object.keys(value).length > 0;

/** The texts of a flat output by their key, when one of them is prose: read as its words first. One with more nested in it, or JSON in a text, has none: a tree says where each stands (F18). */
function proseFieldsOf(output: object): { path: string; text: string }[] {
	const values = Object.entries(output);
	if (values.some(([, each]) => isNesting(each))) return [];
	const fields = values.flatMap(([key, text]) =>
		typeof text === "string"
			? [{ path: Array.isArray(output) ? `[${key}]` : key, text }]
			: [],
	);
	return fields.some(({ text }) => text.length >= PROSE_LEAST) &&
		!fields.some(({ text }) => holdsJson(text))
		? fields
		: [];
}

/** A structured output's texts, each under its path; the only one there is, alone. */
const ProseFields = (props: {
	fields: readonly { path: string; text: string }[];
	/** Under its path even alone: it stands beside something else. */
	isNamed?: boolean;
}) => (
	<div className="xd-fields" data-component="ProseFields">
		{props.fields.map(({ path, text }) => (
			<div className="xd-field" key={path}>
				{(props.isNamed || props.fields.length > 1) && <span>{path}</span>}
				<div className="xd-text xd-prose">{text}</div>
			</div>
		))}
	</div>
);

/** A node's output readable: a conversation as one, what stands beside it in the JSON viewer; text as text, once, its whole
 * JSON behind `raw`; the rest in the JSON viewer, under the node's name. */
export function ReadableOutput(props: { output: unknown; name?: string }) {
	const [isRaw, setRaw] = useState(false);
	const { output, name = "output" } = props;
	const messages = conversationIn(output);
	const beside = besideIt(output);
	if (typeof output === "string" && !holdsJson(output))
		return (
			<div className="xd-readable">
				<div className="xd-text">{output}</div>
			</div>
		);
	if (
		typeof output === "number" ||
		typeof output === "boolean" ||
		output === null ||
		output === undefined
	)
		return (
			<div className="xd-readable">
				<code className="xd-scalar">{String(output)}</code>
			</div>
		);
	const fields =
		messages || typeof output !== "object" ? [] : proseFieldsOf(output);
	const fieldsBeside = beside ? proseFieldsOf(beside) : [];
	if (!messages && !fields.length)
		return (
			<div className="xd-readable">
				<JsonViewer value={output} path={name} openDepth={3} />
			</div>
		);
	return (
		<div className="xd-readable">
			{isRaw ? (
				<JsonViewer value={output} path={name} openDepth={3} />
			) : messages ? (
				<>
					<Transcript messages={messages} />
					{fieldsBeside.length ? (
						<ProseFields fields={fieldsBeside} isNamed />
					) : (
						beside && <JsonViewer value={beside} path={name} openDepth={3} />
					)}
				</>
			) : (
				<ProseFields fields={fields} />
			)}
			<button
				type="button"
				className="xd-raw"
				data-testid="raw-output-toggle"
				aria-pressed={isRaw}
				onClick={() => setRaw(!isRaw)}
			>
				{isRaw ? "readable" : "raw"}
			</button>
		</div>
	);
}
