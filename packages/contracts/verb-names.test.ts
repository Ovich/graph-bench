// Every verb the CLI types is one the control API serves: a VerbName missing from VERB_NAMES answers 404.
import { expect, test } from "bun:test";
import { VERB_NAMES, type VerbName } from ".";

test("every VerbName is in VERB_NAMES", () => {
	const every: Record<VerbName, true> = {
		brief: true,
		attach: true,
		detach: true,
		run: true,
		wait: true,
		resume: true,
		show: true,
		lab: true,
		resend: true,
		purge: true,
		record: true,
		grade: true,
		rates: true,
		find: true,
		version: true,
		replay: true,
		experiment: true,
		human: true,
		note: true,
		compare: true,
		calibrate: true,
		export: true,
		notes: true,
		decide: true,
		verdict: true,
		confirm: true,
		golden: true,
		budget: true,
	};
	expect<string[]>([...VERB_NAMES].sort()).toEqual(Object.keys(every).sort());
});
