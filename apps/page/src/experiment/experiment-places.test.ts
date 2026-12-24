// The addresses the bench prints, each opening its place; how many panels show one, and where Escape goes from it.
import { expect, test } from "bun:test";
import { experiment, versionNamed } from "./experiment.fixture";
import {
	pairAfter,
	placeFollowed,
	placeRead,
	rowOfPlace,
} from "./experiment-page";
import {
	draftAddressOf,
	experimentAddressOf,
	experimentsPlaceOf,
	isExperimentsAddress,
	LABS_ADDRESS,
	setupAddressOf,
} from "./experiment-places";
import {
	keptShares,
	panesAt,
	panesOpen,
	placeAbove,
	roomIn,
	sharesKeyOf,
	sharesMoved,
} from "./panes";

test("an experiment, a comparison of it and a pair open at what the bench prints, and are written back the same", () => {
	const places = {
		"exp:1": { experiment: 1 },
		"exp:1/compare:15": { experiment: 1, comparison: 15 },
		"exp:1/compare:15/p1": { experiment: 1, comparison: 15, pair: "p1" },
		// replayed and not judged: there is no comparison to name
		"exp:1/v4": { experiment: 1, version: "v4" },
		"exp:1/v4/p2": { experiment: 1, version: "v4", pair: "p2" },
		// F21: a case by its own name; a name that only begins as a pair's is one
		"exp:1/original/r264": {
			experiment: 1,
			version: "original",
			caseName: "r264",
		},
		"exp:1/original/p2-late": {
			experiment: 1,
			version: "original",
			caseName: "p2-late",
		},
	};
	for (const [address, place] of Object.entries(places)) {
		expect(experimentsPlaceOf(address)).toEqual({
			screen: "experiment",
			...place,
		});
		expect(experimentAddressOf(place)).toBe(address);
		expect(isExperimentsAddress(address)).toBe(true);
	}
});

test("the other places: every experiment, a setup, the labels, a sample's run, the labs; a lab's bare name stays a lab", () => {
	expect(experimentsPlaceOf("").screen).toBe("overview");
	expect(experimentsPlaceOf(setupAddressOf(1, 2))).toEqual({
		screen: "setup",
		experiment: 1,
		rubric: 2,
	});
	// a draft by its file, whatever its name holds
	const file = "experiments/a b/exp:1 100%.yaml";
	expect(experimentsPlaceOf(draftAddressOf(file))).toEqual({
		screen: "draft",
		file,
	});
	expect(isExperimentsAddress(draftAddressOf(file))).toBe(true);
	expect(experimentsPlaceOf("exp:2/calibration").screen).toBe("calibration");
	const id = "exp:1/c1/v2/3";
	expect(experimentsPlaceOf(id)).toEqual({ screen: "sample", id });
	expect(experimentsPlaceOf(LABS_ADDRESS)).toEqual({ screen: "labs" });
	expect(experimentsPlaceOf("tone-fix")).toEqual({
		screen: "lab",
		name: "tone-fix",
	});
	expect(isExperimentsAddress("tone-fix")).toBe(false);
	expect(isExperimentsAddress("")).toBe(false);
});

test("an experiment's address opens its versions alone: none is chosen for the person", () => {
	const alone = { experiment: 1 };
	expect(placeRead(experiment, alone)).toEqual(alone);
	expect(panesOpen(alone, true)).toEqual(["versions"]);
});

test("the address of a version's replays is its comparison's once its judges are asked, the same pair open", () => {
	const replays = { experiment: 1, version: "v4", pair: "p2" };
	const with4 = (more: Parameters<typeof versionNamed>[1]) => ({
		...experiment,
		versions: [...experiment.versions, versionNamed("v4", more)],
	});
	expect(placeRead(with4({ unjudged: true }), replays)).toEqual(replays);
	expect(placeRead(with4({ result: 7 }), replays)).toEqual({
		experiment: 1,
		comparison: 7,
		pair: "p2",
	});
	const compared = { experiment: 1, comparison: 2, pair: "p1" };
	expect(placeRead(experiment, compared)).toEqual(compared);
	// one there is nothing of is asked for by its name, and said not to be there
	const none = { experiment: 1, version: "v9" };
	expect(placeRead(experiment, none)).toEqual(none);
});

test("F40: left open on a version's result, the page goes on with its next, judged on other questions too; an earlier one opened on purpose stays, as does a pair being read", () => {
	const withResult = (result: number) => ({
		...experiment,
		versions: [versionNamed("v1", { result })],
	});
	const place = { experiment: 1, comparison: 2 };
	const first = placeFollowed(withResult(2), place, undefined);
	expect(first.read).toEqual(place);
	const reading = { ...place, pair: "p3" };
	expect(placeFollowed(withResult(4), reading, first.soFar).read).toEqual(
		reading,
	);
	const next = placeFollowed(withResult(4), place, first.soFar);
	expect(next.read.comparison).toBe(4);
	// a pair pressed there opens there, never back on the one the address names
	expect(placeFollowed(withResult(4), reading, next.soFar).read).toEqual({
		...reading,
		comparison: 4,
	});
	expect(placeFollowed(withResult(4), place, undefined).read).toEqual(place);
});

test("as deep as the address says: the versions, one beside them, then its case beside it, the versions out of sight", () => {
	expect([2560, 900, 899].map(roomIn)).toEqual([2, 2, 1]);
	const places = [
		{ experiment: 1 },
		{ experiment: 1, comparison: 3 },
		{ experiment: 1, comparison: 3, pair: "p1" },
	];
	expect(places.map((place) => panesAt(panesOpen(place, true), 2))).toEqual([
		["versions"],
		["versions", "version"],
		["version", "case"],
	]);
	expect(places.map((place) => panesAt(panesOpen(place, true), 1))).toEqual([
		["versions"],
		["version"],
		["case"],
	]);
	// what is out of sight is still open: it comes back as it was
	expect(places.map((place) => panesOpen(place, true).length)).toEqual([
		1, 2, 3,
	]);
});

test("F21: a case open by its name is as deep as a pair, and closes to the same place", () => {
	const original = { experiment: 1, version: "original" };
	const place = { ...original, caseName: "r264" };
	expect(panesOpen(place, true)).toEqual(["versions", "version", "case"]);
	expect(panesOpen(place, false)).toEqual(["versions", "case"]);
	expect(placeAbove(place, true)).toEqual(original);
	expect(placeAbove(place, false)).toEqual({ experiment: 1 });
	// a version judged since is read at its comparison, the same case open
	expect(
		placeRead(
			{
				...experiment,
				versions: [versionNamed("v4", { result: 7 })],
			},
			{ experiment: 1, version: "v4", caseName: "r264" },
		),
	).toEqual({ experiment: 1, comparison: 7, caseName: "r264" });
});

test("the deepest panel closes first: the case, then the version, then the experiment", () => {
	const version = { experiment: 1, comparison: 3 };
	expect(placeAbove({ ...version, pair: "p1" }, true)).toEqual(version);
	expect(placeAbove(version, true)).toEqual({ experiment: 1 });
	expect(placeAbove({ experiment: 1 }, true)).toBeUndefined();
	// the same of one not judged yet
	const replayed = { experiment: 1, version: "v4" };
	expect(placeAbove({ ...replayed, pair: "p1" }, true)).toEqual(replayed);
	expect(placeAbove(replayed, true)).toEqual({ experiment: 1 });
});

test("before any version the original's answers open beside the cases, no version between them, and close back to them", () => {
	const open = { experiment: 7, version: "original", pair: "p1" };
	expect(panesOpen(open, false)).toEqual(["versions", "case"]);
	expect(placeAbove(open, false)).toEqual({ experiment: 7 });
	expect(placeAbove({ experiment: 7 }, false)).toBeUndefined();
});

test("a line moves the two panels beside it, neither under its least; the widths are kept by which panels stand there, a version first wider than its list", () => {
	const three = [0.4, 0.3, 0.3];
	const near = (shares: number[]) => shares.map((each) => +each.toFixed(2));
	expect(near(sharesMoved(three, 0, 0.05))).toEqual([0.45, 0.25, 0.3]);
	expect(near(sharesMoved(three, 1, 0.5))).toEqual([0.4, 0.38, 0.22]);
	expect(near(sharesMoved(three, 0, -0.9))).toEqual([0.22, 0.48, 0.3]);
	const kept = new Map([[sharesKeyOf(["version", "case"]), "[0.6,0.4]"]]);
	const storage = { getItem: (key: string) => kept.get(key) ?? null };
	expect(keptShares(["version", "case"], true, storage)).toEqual([0.6, 0.4]);
	expect(keptShares(["versions", "version"], true, storage)).toEqual([
		0.38, 0.62,
	]);
	for (const held of ["[0.6]", "[1,1]", "nonsense", "null"])
		expect(
			keptShares(["versions", "case"], true, { getItem: () => held }),
		).toEqual([0.5, 0.5]);
});

test("a step goes to the pair after or before as the cases are listed, and not past either end", () => {
	const pairs = [{ id: "p4" }, { id: "p1" }, { id: "p9" }];
	expect(pairAfter(pairs, "p4", 1)).toBe("p1");
	expect(pairAfter(pairs, "p1", -1)).toBe("p4");
	expect(pairAfter(pairs, "p9", 1)).toBeUndefined();
	expect(pairAfter(pairs, "p4", -1)).toBeUndefined();
});

test("F21: a case's own address opens its first row, on the original or a version; a pair's still opens that pair", () => {
	const rows = [
		{ id: "p1", case: "c1", replays: [1, 2], readings: [] },
		{ id: "p3", case: "c1", replays: [3], readings: [] },
		{ id: "p4", case: "c2", replays: [1], readings: [] },
	];
	const at = (place: { pair?: string; caseName?: string }, isOriginal = true) =>
		rowOfPlace(rows, place, isOriginal)?.id;
	expect(at({ caseName: "c2" })).toBe("p4");
	expect(at({ caseName: "c1" }, false)).toBe("p1");
	expect(at({ caseName: "c9" })).toBeUndefined();
	expect(at({ pair: "p2" })).toBe("p1");
	expect(at({ pair: "p2" }, false)).toBeUndefined();
	expect(at({ pair: "p3" }, false)).toBe("p3");
	expect(at({})).toBeUndefined();
});
