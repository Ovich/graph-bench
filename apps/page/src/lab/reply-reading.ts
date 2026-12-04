// A reply as the agent read it (call-labs#D22, #D26): the paths its `show v:<variant> --read` masked, read from each try.
import type { LabRead } from "@graph-bench/contracts";

/** The paths read of a variant, each once, in the order first read. */
export function readPathsOf(reads: LabRead[], variant: string): string[] {
	return [
		...new Set(
			reads
				.filter((read) => read.variant === variant)
				.flatMap((read) => read.paths),
		),
	];
}

/** `response.content[0].text` (or `content[0].text`) in a try's response JSON; a string that holds JSON is read into. */
export function valueAtPath(response: unknown, path: string): unknown {
	const steps = path
		.replace(/^response\.?/, "")
		.split(/\.|\[(\d+)\]/)
		.filter((step) => step !== undefined && step !== "");
	let value: unknown = response;
	for (const step of steps) {
		if (typeof value === "string") value = parsedOrSelf(value);
		if (value === null || typeof value !== "object") return undefined;
		value = (value as Record<string, unknown>)[step];
	}
	return value;
}

function parsedOrSelf(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return text;
	}
}
