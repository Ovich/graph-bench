// What a run costs, read from its stream alone: its model calls' usage as each one ends, priced; nothing of them kept.
import { ChatEvents, ChatUsage, type StreamPart } from "@graph-bench/langgraph";
import type { Records } from "../records";
import { usageCostOf } from "./call-pricing";
import { priceTableOf } from "./price-table";

/** The dollars of a stream's model calls, those priced; what came before it broke, where it does. */
export async function streamDollars(
	{ project }: Pick<Records, "project">,
	parts: AsyncIterable<StreamPart>,
): Promise<number> {
	const table = priceTableOf(project.folder);
	const modelOf = new Map<string, string>();
	let dollars = 0;
	try {
		for await (const part of parts) {
			const event = ChatEvents.of(part);
			if (event?.kind === "chat-model-start" && event.model)
				modelOf.set(event.lcRunId, event.model);
			if (event?.kind === "chat-model-end")
				dollars +=
					usageCostOf(
						table,
						modelOf.get(event.lcRunId) ?? null,
						ChatUsage.of(event.usage, event.responseUsage),
					).cost ?? 0;
		}
	} catch {
		// the server went away: what it said until then was paid
	}
	return dollars;
}
