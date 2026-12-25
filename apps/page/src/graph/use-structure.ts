// A graph's definition, as its server gives it now or as the records kept it, at the xray chosen (calls#D36).
import type { GraphStructure } from "@graph-bench/contracts";
import { useEffect, useState } from "react";

/** The graph drawn with each subgraph as one node (0) or with its insides (1), as the server's `xray` (calls#D36). */
export type GraphXray = 0 | 1;

/** The pause before the one quiet retry of a structure its server did not give (D1-6). */
const STRUCTURE_RETRY_PAUSE_MS = 500;

/**
 * A graph's structure; a 502 (its server did not answer the bench this once) is asked again once, quietly, before
 * the page says it can't be read (D1-6: ~5 of 80 loads on a busy instance).
 */
export async function readStructure(
	graphId: string,
	asked: { xray: GraphXray; at?: string },
	pauseMs = STRUCTURE_RETRY_PAUSE_MS,
): Promise<GraphStructure | { problem: string }> {
	const at = asked.at ? `&at=${encodeURIComponent(asked.at)}` : "";
	const path = `/api/graphs/${encodeURIComponent(graphId)}/structure?xray=${asked.xray}${at}`;
	for (let attempt = 0; ; attempt++) {
		try {
			const response = await fetch(path);
			if (response.ok) return (await response.json()) as GraphStructure;
			if (response.status !== 502 || attempt > 0)
				return { problem: await response.text() };
		} catch (error) {
			return { problem: String(error) };
		}
		await new Promise((resolve) => setTimeout(resolve, pauseMs));
	}
}

/**
 * The definition to draw: the one a run had, from its start `at`, else the newest. Until the one asked for has come none
 * is handed on, and the drawing before stays (V4-24). `readKey` changes when it may be another now.
 */
export function useStructure(asked: {
	graphId?: string;
	at?: string;
	readKey: string;
}) {
	const { graphId, at } = asked;
	const [xray, setXray] = useState<GraphXray>(1);
	const [held, setHeld] = useState<{
		key: string;
		read: GraphStructure | { problem: string };
	}>();
	const key = JSON.stringify([graphId, xray, at]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `readKey` asks for it again.
	useEffect(() => {
		if (!graphId) return;
		let isCurrent = true;
		readStructure(graphId, { xray, at }).then((read) => {
			if (!isCurrent) return;
			// one that was read stays when a later read of it fails
			setHeld((was) =>
				"problem" in read && was?.key === key && !("problem" in was.read)
					? was
					: { key, read },
			);
		});
		return () => {
			isCurrent = false;
		};
	}, [key, asked.readKey]);
	const read = held?.key === key ? held.read : undefined;
	return {
		served: read && !("problem" in read) ? read : null,
		problem: read && "problem" in read ? read.problem : undefined,
		xray,
		setXray,
	};
}
