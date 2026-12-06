// What a captured call carries beyond the stream (capture-hook#D8, US3): the tools with their definitions, the request's
// own parameters as sent, and what the hook saw of the exchange. Each reads only the call view's contract.
import {
	type CallDetail,
	type CapturedCallFacts,
	REQUEST_NOT_CAPTURED,
} from "@graph-bench/contracts";
import { JsonViewer } from "../lib/json-viewer";

/** One tool's definition: its name and first line of description, its whole definition opened. */
export function ToolDefinitions(props: { definitions: unknown[] }) {
	return (
		<div className="tooldefs" data-testid="tool-definitions">
			{props.definitions.map((definition, index) => {
				const tool = (definition ?? {}) as {
					name?: unknown;
					description?: unknown;
				};
				const name =
					typeof tool.name === "string" ? tool.name : `tool ${index + 1}`;
				const description =
					typeof tool.description === "string"
						? (tool.description.split("\n")[0] ?? "")
						: "";
				return (
					<details key={name} className="xb tooldef">
						<summary className="xbh">
							<b>{name}</b>
							{description && <span className="f">{description}</span>}
						</summary>
						<JsonViewer value={definition} path={`tools[${index}]`} />
					</details>
				);
			})}
		</div>
	);
}

/** US6: a call the hook did not see says what its request lacks. */
export function RequestNotCaptured() {
	return (
		<p className="f" data-testid="request-not-captured">
			{REQUEST_NOT_CAPTURED}
		</p>
	);
}

/** A captured request that carries no such parameter says so, never leaves the row out (US3). */
const NOT_SET = "not set in the request";

const compactOf = (value: unknown): string =>
	typeof value === "string" ? value : JSON.stringify(value);

/** The request's parameters as sent, the rows the parameters panel adds for a captured call; absent ones are not drawn. */
export function requestParametersOf(
	parameters: CallDetail["parameters"],
): [string, string][] {
	const own: [string, unknown][] = [
		["tool_choice", parameters.toolChoice],
		["thinking", parameters.thinking],
		["effort", parameters.effort],
	];
	return [
		...own.map(([name, value]): [string, string] => [
			name,
			value === undefined ? NOT_SET : compactOf(value),
		]),
		...Object.entries(parameters.otherParams ?? {}).map(
			([name, value]): [string, string] => [name, compactOf(value)],
		),
	];
}

const headersOf = (headers: Record<string, string>) => (
	<dl>
		{Object.entries(headers).map(([name, value]) => (
			<div key={name}>
				<dt>{name}</dt>
				<dd>{value}</dd>
			</div>
		))}
	</dl>
);

/** What the hook saw of the exchange, as rows of the parameters panel: where it went, the task, each attempt. */
export function exchangeRowsOf(
	captured: CapturedCallFacts,
): [string, string][] {
	return [
		["sent to", `${captured.host}${captured.path}`],
		...(captured.taskId ? [["task", captured.taskId] as [string, string]] : []),
		...captured.attempts.map((attempt): [string, string] => [
			attempt.retry === 0 ? "attempt" : `retry ${attempt.retry}`,
			`${attempt.error ?? attempt.status ?? "no answer"}${attempt.tookMs === undefined ? "" : ` · ${attempt.tookMs.toLocaleString()} ms`}`,
		]),
	];
}

/** The headers the hook kept, after its allowlist, under the parameters panel's rows. */
export function CapturedHeaders(props: { captured: CapturedCallFacts }) {
	const { captured } = props;
	return (
		<div data-testid="captured-headers">
			<details className="hdrs">
				<summary className="f">
					request headers · every value outside the allowlist is [redacted]
				</summary>
				{headersOf(captured.requestHeaders)}
			</details>
			<details className="hdrs">
				<summary className="f">response headers</summary>
				{headersOf(captured.responseHeaders)}
			</details>
		</div>
	);
}
