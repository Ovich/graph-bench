// LiveNow (doc 1374): "N runs live" with the pulse; else whether recording is on; one button that opens Now.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LiveNow, liveNowWordsOf } from "./live-now";

test("runs recording: their count, long and short, and the pulse", () => {
	expect(liveNowWordsOf(3, true)).toMatchObject({
		long: "3 runs live",
		short: "3",
	});
	expect(liveNowWordsOf(1, true).long).toBe("1 run live");
	const entry = renderToStaticMarkup(
		<LiveNow liveCount={3} isRecording onOpenNow={() => {}} />,
	);
	expect(entry).toContain('class="live-now"');
	expect(entry).toContain('data-testid="pulse"');
});

test("nothing running: recording on, or off, said quietly", () => {
	expect(liveNowWordsOf(0, true).long).toBe("recording on · no run right now");
	expect(liveNowWordsOf(0, false).long).toBe("recording off");
	const entry = renderToStaticMarkup(
		<LiveNow liveCount={0} isRecording={false} onOpenNow={() => {}} />,
	);
	expect(entry).toContain('class="live-now quiet"');
	expect(entry).not.toContain('data-testid="pulse"');
});
