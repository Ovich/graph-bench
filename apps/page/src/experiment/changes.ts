// What each variant changed in the request, read from the lab's own context: the blocks and parameters that differ from
// its parent. Two variants given the same edit have the same key, whatever call they were made on.
import type { ExperimentCallRounds, LabContext } from "@graph-bench/contracts";
import type { ContextBlock } from "../calls";
import { contextPathOf, useVersionedReads } from "../lab";
import { lineDiffOf } from "../lib/line-diff";
import { useRoundsVersions } from "./labs";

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

/** The change of each variant asked for. Each is read once, and again only when its own lab's rounds changed. */
export function useChanges(
	refs: VariantRef[],
	calls: ExperimentCallRounds[],
): Map<string, VariantChange> {
	const versions = useRoundsVersions(calls);
	return useVersionedReads<LabContext, VariantChange>(
		refs.map((ref) => ({
			id: ref.variant,
			path: contextPathOf(ref.lab, ref.variant),
			version: versions.get(ref.lab) ?? "",
			hold: (context) => changeOf(ref, context),
		})),
	);
}
