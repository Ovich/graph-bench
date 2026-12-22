// T26: an experiment the records no longer hold is said in place, with why; never "No experiment 3."
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { GoneNotice, goneWhyOf } from "./gone-notice";

const dropped = {
	at: "2026-12-22T00:41:00.000Z",
	fromSchema: 10,
	toSchema: 11,
	count: 3,
	copy: "C:\\home\\records-schema10.sqlite",
};
const instance = {
	experiments: { count: 2, dropped },
	instance: { port: 4180, startedAt: "2026-12-22T00:41:00.000Z", version: "x" },
	project: {
		folder: "C:\\JOBAPP\\.claude\\worktrees\\draft-fixtures",
		name: "JOBAPP",
	},
};

test("dropped by an upgrade: when, from which format, how many, spend counted, the copy, and the way back", () => {
	const html = renderToStaticMarkup(
		<GoneNotice n={3} held={[4, 5]} instance={instance} onBack={() => {}} />,
	);
	expect(html).toContain("Experiment 3 is no longer in the records");
	expect(html).toContain(
		"(format 10 → 11): the 3 experiments made before it were dropped, their spend still counted.",
	);
	expect(html).toContain("records-schema10.sqlite");
	expect(html).toContain("Back to the experiments");
	expect(html).not.toContain("No experiment 3");
});

test("V2-17: one experiment dropped is said in the singular", () => {
	expect(
		goneWhyOf(1, [], {
			experiments: { count: 0, dropped: { ...dropped, count: 1 } },
		}),
	).toContain(
		"the 1 experiment made before it was dropped, its spend still counted.",
	);
});

test("not dropped (newer than what the records hold, or no upgrade): the checkout this bench serves and what it holds, no guess", () => {
	const why = goneWhyOf(9, [4, 5], instance);
	expect(why).toContain(
		"This bench serves C:\\JOBAPP\\.claude\\worktrees\\draft-fixtures, and its records hold experiments 4, 5",
	);
	expect(why).toContain("shows on that checkout's bench");
	expect(why).not.toContain("agent");
	expect(
		goneWhyOf(1, [], { ...instance, experiments: { count: 0 } }),
	).toContain("its records hold no experiment now");
});

test("T121: after a purge, the empty records say what was done and the next step, never a bare 'yet'", () => {
	const why = goneWhyOf(1, [], { ...instance, experiments: { count: 0 } });
	expect(why).toContain("a purge removes them, their spend kept");
	expect(why).toContain("To begin one: gbench start <graph>");
	expect(why).not.toContain("yet");
	expect(goneWhyOf(9, [4, 5], instance)).not.toContain("gbench start");
});
