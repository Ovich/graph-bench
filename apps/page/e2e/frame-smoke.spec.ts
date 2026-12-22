import { expect, test } from "@playwright/test";

// GB_BASE_URL is the bench's plain page address (index#1242 A).
const baseUrl = process.env.GB_BASE_URL;

test("the frame renders in both themes, shows the empty state, and says when the bench stops", async ({
	page,
}) => {
	test.skip(!baseUrl, "GB_BASE_URL is not set");
	const consoleErrors: string[] = [];
	let benchStopped = false;
	page.on("console", (message) => {
		if (message.type() === "error" && !benchStopped)
			consoleErrors.push(message.text());
	});
	await page.emulateMedia({ colorScheme: "light" });
	await page.goto(baseUrl as string);

	const html = page.locator("html");
	await expect(page.getByTestId("app-shell")).toBeVisible();
	await expect(html).toHaveAttribute("data-theme", "light");
	// the smoke's folder has no langgraph.json: an app project (app-project#1261), so no server advice. Since T126 the
	// page says the CLI's own lines (bare gbench's "app project: …" and "store capture: …"), each on a line of its own
	const empty = page.getByTestId("empty-state");
	await expect(empty).toContainText("app project: no run yet;");
	await expect(page.getByTestId("empty-store-capture")).toContainText(
		"store capture:",
	);
	const [said, storeLine] = await Promise.all([
		empty.evaluate((node) => node.firstChild?.textContent ?? ""),
		page.getByTestId("empty-store-capture").boundingBox(),
	]);
	expect(said).toMatch(/^app project: /);
	const emptyBox = await empty.boundingBox();
	// the store capture line below the app project line, never run on after it
	expect((storeLine?.y ?? 0) > (emptyBox?.y ?? 0)).toBe(true);
	await expect(page.getByTestId("sources-line")).toContainText(
		"app project: no run yet",
	);
	await expect(page.getByTestId("sidebar-no-graph")).toHaveCount(0);

	await page.getByTestId("theme-toggle").click();
	await expect(html).toHaveAttribute("data-theme", "dark");
	await expect(page.getByTestId("app-shell")).toBeVisible();

	benchStopped = true;
	await page.route("**/api/state", (route) => route.abort("connectionrefused"));
	// three missed polls, 2 s apart, each waiting up to 4 s (bench-connection.ts)
	await expect(page.getByTestId("disconnected-banner")).toBeVisible({
		timeout: 15_000,
	});
	// T26: said in words, with no command; the page tries again, and at once on "try now"
	const banner = page.getByTestId("disconnected-banner");
	await expect(banner).toContainText("The bench is not answering since");
	await expect(banner).not.toContainText("gbench");
	await expect(banner.getByTestId("try-now")).toBeVisible();
	await expect(page.getByTestId("empty-state")).toBeVisible();

	expect(consoleErrors).toEqual([]);
});
