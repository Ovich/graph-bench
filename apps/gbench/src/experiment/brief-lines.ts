// The brief's lines of the experiment side (T116d), beside the pool's and the budget's in the bare status: whether the
// instance is busy, then the running experiment's stage (stage.ts) as the page shows it.
import { type Records, versionNumbersOf } from "../records";
import { Work } from "./line-queue";
import { Overview } from "./overview";
import { soFarWords } from "./stage-times";

/**
 * `instance: idle` or `instance: busy · exp:3, below`, then the running experiment's stage and its judge files waiting,
 * `experiment exp:3 running: judging v2 · 40 of 72 judgments · 4 judge files waiting`.
 */
export function experimentBriefLines(records: Records): string[] {
	const running = records.experiments.running();
	const stage = running && Overview.stageNow(records);
	const busy = Work.isUnderway(records);
	// SH3-3: the experiment's own numbering, as show says its versions (T16)
	const { shown } = versionNumbersOf(records, running);
	return [
		// the stage itself is the experiment's line: said once
		busy
			? `instance: busy · ${running ? `exp:${running.n}, below` : Work.doingWords(records) || "an experiment's line"}`
			: "instance: idle",
		...(running
			? [
					[
						// V5-m12: halted, `stopped` is said once, by the state word; its words and cause follow bare
						`experiment exp:${running.n} ${Overview.stateWordOf("running", stage)}: ${stage?.halt ? (stage.countWords ?? stage.words) : (stage?.words ?? "nothing under way")}${busy ? soFarWords(stage?.times) : ""}`,
						...(stage?.halt ? [stage.halt.cause] : []),
						...(stage?.waiting ? [stage.waiting] : []),
					]
						.map(shown)
						.join(" · "),
				]
			: []),
	];
}
