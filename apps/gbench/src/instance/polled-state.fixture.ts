// What a page is told by its poll, worked out at once: what the instance keeps for the page's thread, and what the thread
// reads of the records (`page/state-routes.ts`).
import type { InstanceState } from "@graph-bench/contracts";
import { recordedStateOf } from "../page/recorded-state";
import { type BenchFieldsOptions, benchFieldsOf } from "./bench-fields";

export const stateOf = ({
	instance,
	...options
}: BenchFieldsOptions & Pick<InstanceState, "instance">): InstanceState => ({
	...benchFieldsOf(options),
	instance,
	...recordedStateOf(options.records),
});
