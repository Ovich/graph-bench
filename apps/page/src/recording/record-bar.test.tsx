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
	expect(html).toContain("hook error ×3");
	expect(html).toContain(
		'title="last: output kept in intake_js: TypeError: x"',
	);
	expect(shown({ on: false })).not.toContain("hook-errors");
});

test("×910: an older hook's errors fold into one quiet line, never red; the hook loaded now's alone are counted", () => {
	const html = shown({
		on: true,
		id: 1,
		since: new Date().toISOString(),
		hookErrorsEarlier: {
			count: 910,
			last: "Error: the store serves no get",
			before: "0.3.0-ab12",
		},
	});
	expect(html).not.toContain("rechookerr");
	expect(html).not.toContain("hook error ×");
	expect(html).toContain("910 earlier, from an older hook (before 0.3.0-ab12)");
	expect(html).toContain('title="last: Error: the store serves no get"');
});

test("T126 V2-1: on, the CLI's own recording line under the switch: rec, since, by whose words, no hooked app running", () => {
	const said =
		"recording on for app (all its checkouts) (rec 2, since 13:05, by 'yes, record') (no hooked app running)";
	const html = renderToStaticMarkup(
		<RecordBar
			recording={{ on: true, id: 2, since: new Date().toISOString() }}
			said={said}
			disconnected={false}
		/>,
	);
	expect(html).toContain('data-testid="recording-line"');
	expect(html).toContain("by &#x27;yes, record&#x27;) (no hooked app running)");
});

test("V4-7, V4-7b: off, the CLI's own off line under the switch, and the switch says what turning it on does", () => {
	const html = renderToStaticMarkup(
		<RecordBar
			recording={{ on: false }}
			said="recording: off · rec 3 kept 2 runs · nothing new is kept"
			disconnected={false}
		/>,
	);
	expect(html).toContain('data-testid="recording-line"');
	expect(html).toContain(
		"recording: off · rec 3 kept 2 runs · nothing new is kept",
	);
	expect(html).toContain(
		'title="record: every run of these graphs is kept until you press it again, by the page"',
	);
});
