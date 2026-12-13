// What each variant changed in the request, read from the lab's own context: the blocks and parameters that differ from
// its parent. Two variants given the same edit have the same key, whatever call they were made on.
import type { LabContext } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import type { ContextBlock } from "../calls";
import { lineDiffOf } from "../lib/line-diff";
import { readJson } from "../lib/read-json";

export interface VariantChange {
	variant: string;
	parent: string;
	parentIsOriginal: boolean;
	blocks: ContextBlock[];
	context: LabContext;
	/** Equal for the same edit to the same text. */
	key: string;
	/** `+ At most 180 words.`: the first line added, else the first removed, else the first parameter. */
	firstLine?: string;
	/** How many lines were added or removed besides. */
	moreLines: number;
}

export interface VariantRef {
	lab: string;
	variant: string;
}

function changeOf(ref: VariantRef, context: LabContext): VariantChange {
	const blocks = context.blocks.filter((block) => block.change);
	const parameters = context.parameterChanges ?? [];
	const lines = blocks
		.flatMap((block) => lineDiffOf(block.parentText ?? "", block.text))
		.filter((line) => line.sign !== " " && line.text.trim() !== "");
	const first = lines.find((line) => line.sign === "+") ?? lines[0];
	const parameter = parameters[0];
	return {
		variant: ref.variant,
		parent: context.parent ?? "",
		parentIsOriginal: context.parent === ref.lab,
		blocks,
		context,
		key: JSON.stringify([
			blocks.map((block) => [block.address, block.text, block.parentText]),
			parameters,
		]),
		firstLine: first
			? `${first.sign === "+" ? "+" : "−"} ${first.text.trim()}`
			: parameter &&
				`${parameter.key}: ${"after" in parameter ? JSON.stringify(parameter.after) : "removed"}`,
		moreLines: Math.max(0, lines.length + parameters.length - 1),
	};
}

/** The change of each variant asked for; those not read yet are missing. */
export function useChanges(
	refs: VariantRef[],
	liveSeq: number,
): Map<string, VariantChange> {
	const [read, setRead] = useState<Map<string, VariantChange>>(new Map());
	const key = refs.map((ref) => `${ref.lab}\t${ref.variant}`).join("\n");
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads them again (see-graph#D25).
	useEffect(() => {
		let current = true;
		const asked = key
			.split("\n")
			.filter(Boolean)
			.map((line): VariantRef => {
				const [lab = "", variant = ""] = line.split("\t");
				return { lab, variant };
			});
		Promise.all(
			asked.map(async (ref) => {
				const reading = await readJson<LabContext>(
					`/api/labs/${encodeURIComponent(ref.lab)}/variants/${encodeURIComponent(ref.variant)}/context`,
				);
				return "value" in reading ? changeOf(ref, reading.value) : undefined;
			}),
		).then((changes) => {
			if (!current) return;
			setRead(
				new Map(
					changes.flatMap((change) =>
						change ? [[change.variant, change]] : [],
					),
				),
			);
		});
		return () => {
			current = false;
		};
	}, [key, liveSeq]);
	return read;
}
