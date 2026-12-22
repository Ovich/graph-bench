// CLI decision 10: `run --seed <file>`'s file, a JSON array of items, made the seed file the hook's private store reads.
import { expect, test } from "bun:test";
import { seedOfText } from "./seeded-run";

test("a seed file's items, each namespace taken whole; key null a namespace taken empty; anything else refused", () => {
	expect(
		seedOfText(
			JSON.stringify([
				{ namespace: ["documents", "u1"], key: "cv", value: { text: "…" } },
				{
					namespace: ["documents", "u1"],
					key: "letter",
					value: 1,
					updated_at: "2026-12-01T00:00:00Z",
				},
				{ namespace: ["profile_writes", "u1"], key: null },
			]),
			"intake-gap",
		),
	).toEqual({
		case: "intake-gap",
		namespaces: [
			["documents", "u1"],
			["profile_writes", "u1"],
		],
		items: [
			{ namespace: ["documents", "u1"], key: "cv", value: { text: "…" } },
			{
				namespace: ["documents", "u1"],
				key: "letter",
				value: 1,
				updated_at: "2026-12-01T00:00:00Z",
			},
		],
	});
	expect(seedOfText("{bad", "c")).toHaveProperty("refused");
	expect(
		seedOfText(JSON.stringify({ namespaces: [], items: [] }), "c"),
	).toHaveProperty("refused");
	expect(
		seedOfText(JSON.stringify([{ namespace: "documents", key: "a" }]), "c"),
	).toHaveProperty("refused");
});
