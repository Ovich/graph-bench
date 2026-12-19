// A node's output as the person reads it: a messages list as a transcript (role, text, tool calls as chips, tool
// results folded), any other key as a field, the raw JSON only behind a toggle. Never the stored shape first.
import { useState } from "react";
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

/** The last thing a person wrote in a value that holds messages, itself or under one of its keys. */
export function askedIn(value: unknown): string | undefined {
	const held = isRecord(value) ? Object.values(value) : [];
	const messages = [value, ...held].map(messagesOf).find(Boolean) ?? [];
	return (
		messages.findLast(({ role, text }) => role === "user" && text)?.text ||
		undefined
	);
}

function ValueOf(props: { value: unknown }) {
	const { value } = props;
	const messages = messagesOf(value);
	if (messages) return <Transcript messages={messages} />;
	const message = messageOf(value);
	if (message) return <Transcript messages={[message]} />;
	if (typeof value === "string") return <div className="xd-text">{value}</div>;
	if (typeof value === "number" || typeof value === "boolean" || value === null)
		return <code className="xd-scalar">{String(value)}</code>;
	if (isRecord(value)) {
		const [only, ...others] = Object.values(value);
		// a step that gives messages alone: the key says nothing more
		return others.length === 0 && messagesOf(only) ? (
			<ValueOf value={only} />
		) : (
			<Fields record={value} />
		);
	}
	return <pre className="xd-output">{JSON.stringify(value, null, 2)}</pre>;
}

function Fields(props: { record: Record<string, unknown> }) {
	return (
		<div className="xd-fields">
			{Object.entries(props.record).map(([key, value]) => (
				<div className="xd-field" key={key}>
					<span>{key}</span>
					<ValueOf value={value} />
				</div>
			))}
		</div>
	);
}

/** A node's output readable, with its raw JSON behind a toggle. */
export function ReadableOutput(props: { output: unknown }) {
	const [isRaw, setRaw] = useState(false);
	return (
		<div className="xd-readable">
			{isRaw ? (
				<pre className="xd-output">{JSON.stringify(props.output, null, 2)}</pre>
			) : (
				<ValueOf value={props.output} />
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
