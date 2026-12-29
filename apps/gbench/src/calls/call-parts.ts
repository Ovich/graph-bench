// The parts of a shown call that need nothing of the run (calls#D19): block and tool headers, parameters, the JSON `--read` masks.
import {
	type Block,
	type CallDetail,
	type CallTools,
	TOOLS_FROM_TOOL_USE,
} from "@graph-bench/contracts";
import { NOT_IN_STREAM } from "./consts";

export const indented = (text: string): string =>
	text
		.split("\n")
		.map((line) => `    ${line}`)
		.join("\n");

export function blockHeader(block: Block): string {
	const label = block.address.startsWith("tools[") ? "tools" : block.role;
	return `  ${block.address}  ${label}  ${block.type}  ${block.chars} chars${block.cacheMarker && !block.cacheMarker.isAutomatic ? "  ▲ cache_control" : ""}`;
}

/** The tools a call could use (large-state#D7): their definitions' names, or the names `tool_use` asked for. */
export function toolsLine(tools: CallTools): string {
	if (tools.from === "request")
		return tools.definitions.length
			? `  tools: ${tools.definitions.length} defined in the request`
			: "  tools: none in the request";
	return `  ${TOOLS_FROM_TOOL_USE}: ${tools.names.length ? tools.names.join(", ") : "none"}`;
}

export function parametersLine(detail: CallDetail): string {
	const p = detail.parameters;
	return [
		"parameters:",
		`model ${p.model ?? "not in state"}`,
		...(p.provider ? [`provider ${p.provider}`] : []),
		`max_tokens ${p.maxTokens ?? "—"}`,
		`temperature ${p.temperature ?? "—"}`,
		...(detail.capture !== "exact"
			? [`· not in the stream: ${NOT_IN_STREAM.join(", ")}`]
			: [
					`tool_choice ${p.toolChoice === undefined ? "—" : JSON.stringify(p.toolChoice)}`,
					`thinking ${p.thinking === undefined ? "—" : JSON.stringify(p.thinking)}`,
					`effort ${p.effort ?? "—"}`,
					...Object.entries(p.otherParams ?? {}).map(
						([key, value]) => `${key} ${JSON.stringify(value)}`,
					),
				]),
	].join("  ");
}

/** The request's tools as blocks to show, cut and read like any block (`tools[0]`); the API's order puts them first. */
export function toolBlocksOf(tools: CallTools): Block[] {
	if (tools.from !== "request") return [];
	return tools.definitions.map((definition, index) => {
		const text = JSON.stringify(definition, null, 2);
		const marked =
			typeof definition === "object" &&
			definition !== null &&
			"cache_control" in definition;
		return {
			address: `tools[${index}]`,
			role: "system" as const,
			type: "json" as const,
			chars: text.length,
			...(marked ? { cacheMarker: { ttl: "5m" as const } } : {}),
			text,
		};
	});
}

/** The call's JSON that `--read` masks (calls#D19). */
export function callJsonOf(detail: CallDetail): Record<string, unknown> {
	return {
		row: detail.row,
		capture: detail.capture,
		captured: detail.captured ?? null,
		tools: detail.tools,
		parameters: detail.parameters,
		timing: detail.timing,
		context: detail.context,
		response: detail.response,
		stopReason: detail.stopReason ?? null,
		usage: {
			usage_metadata: detail.usage ?? null,
			"response_metadata.usage": detail.responseUsage ?? null,
		},
	};
}

export function readAt(value: unknown, path: string): unknown {
	const keys = path.match(/[^.[\]]+/g) ?? [];
	return keys.reduce<unknown>((at, key) => {
		if (Array.isArray(at)) return at[Number(key)];
		if (at && typeof at === "object")
			return (at as Record<string, unknown>)[key];
		return undefined;
	}, value);
}
