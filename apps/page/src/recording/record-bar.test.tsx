// The Record switch over the checkouts in use: on, off, and neither when they differ.
import { expect, test } from "bun:test";
import type { RecordingSwitch } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordBar } from "./record-bar";

const shown = (recording: RecordingSwitch) =>
	renderToStaticMarkup(
		<RecordBar recording={recording} disconnected={false} />,
	);

test("checkouts that differ are shown as how many record, never as plain on or off", () => {
	const html = shown({ on: false, partly: { on: 1, of: 3 } });
	expect(html).toContain('<span class="f">1 of 3</span>');
	expect(html).toContain('aria-label="recording in 1 of 3 checkouts"');
	expect(html).not.toContain("min</span>");
	expect(shown({ on: false })).toContain(">record</span>");
	expect(shown({ on: true, id: 1, since: new Date().toISOString() })).toContain(
		"&lt;1 min",
	);
});
