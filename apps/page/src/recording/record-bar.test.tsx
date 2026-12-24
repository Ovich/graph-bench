// The Record switch: the project's, for all its checkouts (T15b), on or off.
import { expect, test } from "bun:test";
import type { RecordingSwitch } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordBar } from "./record-bar";

const shown = (recording: RecordingSwitch) =>
	renderToStaticMarkup(
		<RecordBar recording={recording} disconnected={false} />,
	);

test("the switch shows on with its time, or off", () => {
	expect(shown({ on: false })).toContain(">record</span>");
	expect(shown({ on: true, id: 1, since: new Date().toISOString() })).toContain(
		"&lt;1 min",
	);
});

test("T101, L-d: the capture hooks' errors are counted beside the switch, the last one's place, graph and error on hover; none, nothing", () => {
	const html = shown({
		on: true,
		id: 1,
		since: new Date().toISOString(),
		hookErrors: {
			count: 3,
			first: "store put, before in intake_js: Error: no get",
			last: "output kept in intake_js: TypeError: x",
		},
	});
	expect(html).toContain("3 recording errors");
	expect(html).toContain(
		'title="last: output kept in intake_js: TypeError: x"',
	);
	expect(shown({ on: false })).not.toContain("hook-errors");
});

test("on, what is recorded and since when; an older recorder's errors are told there alone; off, that nothing new is kept", () => {
	const html = shown({
		on: true,
		id: 1,
		since: new Date().toISOString(),
		hookErrorsEarlier: { count: 910, last: "Error: x", before: "0.3.0-ab12" },
	});
	expect(html).toMatch(
		/title="Recording the runs of these graphs, in every checkout, for &lt;1 min, since [^.]*\. Press to stop\.\n910 errors came from an earlier version of the recorder, none since\."/,
	);
	expect(html.replace(/title="[^"]*"/, "")).not.toContain("910");
	expect(shown({ on: false })).toContain(
		'title="Nothing new is kept. Press to record the runs of these graphs."',
	);
});
