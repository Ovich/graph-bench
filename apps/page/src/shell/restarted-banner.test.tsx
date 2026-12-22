import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RESTART_SAID_MS, RestartedBanner } from "./restarted-banner";
import { startsSeenAfter } from "./use-restart-seen";

test("T41: a restart onto another build says the page is the old one and offers the reload, never that it was read anew", () => {
	let seen = startsSeenAfter({}, "2026-12-22T00:30:00Z", "0.2.4 abc");
	seen = startsSeenAfter(seen, "2026-12-22T00:41:00Z", "0.2.4 abc");
	expect(seen).toMatchObject({
		again: "2026-12-22T00:41:00Z",
		newBuild: false,
	});
	const same = renderToStaticMarkup(
		<RestartedBanner at="2026-12-22T00:41:00Z" newBuild={false} />,
	);
	expect(same).toContain("what was open was read anew");
	seen = startsSeenAfter(seen, "2026-12-22T00:50:00Z", "0.2.4 def");
	expect(seen).toMatchObject({ again: "2026-12-22T00:50:00Z", newBuild: true });
	const changed = renderToStaticMarkup(
		<RestartedBanner at="2026-12-22T00:50:00Z" newBuild />,
	);
	expect(changed).toContain("on a new build: this page is the old one.");
	expect(changed).toContain('data-testid="reload-new-build"');
	expect(changed).not.toContain("read anew");
});

test("T51: the banner closes on a press, and on the same build goes by itself after a minute", () => {
	const html = renderToStaticMarkup(
		<RestartedBanner at="2026-12-22T00:41:00Z" newBuild={false} />,
	);
	expect(html).toContain('data-testid="close-restarted"');
	expect(RESTART_SAID_MS).toBe(60_000);
});
