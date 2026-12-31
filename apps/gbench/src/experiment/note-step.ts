// A step of the line at work told in the Activity, in the words `reading/now-doing.ts` says it by.
import type { NowDoing } from "@graph-bench/contracts";
import { type Records, versionNumbersOf } from "../records";
import { besideOriginal, stepWords } from "./reading/now-doing";
import { Work } from "./work";

/** A step of the line at work, in the Activity as it begins, once a line, in the words the page and `show` say it by. */
export function noteStep(
	records: Records,
	what: NowDoing["what"],
	of?: { n: number; versions: readonly string[] },
): void {
	const experiment = of && records.experiments.get(of.n);
	const { shown } = versionNumbersOf(records, experiment);
	const on =
		experiment && besideOriginal(records, experiment, of.versions, shown);
	const text = stepWords({ what, ...(on ? { on } : {}) });
	if (Work.isFirstNote(records, text))
		records.activity.add({ kind: "event", act: false, text });
}
