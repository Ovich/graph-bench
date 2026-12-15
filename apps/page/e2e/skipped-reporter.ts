// At the end of a run, every skipped test and why: a run that skipped the graph tests is never read as all passed.
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

export default class SkippedReporter implements Reporter {
	private skipped: string[] = [];

	onTestEnd(test: TestCase, result: TestResult) {
		if (result.status !== "skipped") return;
		const why = test.annotations
			.filter((each) => each.type === "skip")
			.map((each) => each.description)
			.filter(Boolean)
			.join("; ");
		this.skipped.push(`  skipped: ${test.title}: ${why || "no reason given"}`);
	}

	onEnd() {
		if (this.skipped.length === 0) return;
		console.log(`\n${this.skipped.length} skipped, not passed:`);
		for (const line of this.skipped) console.log(line);
	}
}
