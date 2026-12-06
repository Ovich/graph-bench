import { expect, test } from "@playwright/test";

// One navigation only: GB_BASE_URL may be the instance's one-time link, which a second visit spends.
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
	await expect(page.getByTestId("empty-state")).toContainText(
		"A server elsewhere is attached with gbench <url>",
	);
	await expect(page.getByTestId("sources-line")).toContainText(
		"no server attached",
	);

	await page.getByTestId("theme-toggle").click();
	await expect(html).toHaveAttribute("data-theme", "dark");
	await expect(page.getByTestId("app-shell")).toBeVisible();

	benchStopped = true;
	await page.route("**/api/state", (route) => route.abort("connectionrefused"));
	await expect(page.getByTestId("disconnected-banner")).toBeVisible({
		timeout: 6_000,
	});
	await expect(page.getByTestId("empty-state")).toBeVisible();

	expect(consoleErrors).toEqual([]);
});
