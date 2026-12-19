// The addresses the bench prints, each opening its place; how many panels show one, and where Escape goes from it.
import { expect, test } from "bun:test";
import { experiment, versionNamed } from "./experiment.fixture";
import {
	firstPlaceOf,
	pairAfter,
	pairShown,
	placeRead,
} from "./experiment-page";
import {
	experimentAddressOf,
	experimentsPlaceOf,
	isExperimentsAddress,
	LABS_ADDRESS,
	setupAddressOf,
} from "./experiment-places";
import {
	keptShares,
	panesAt,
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
	expect(experimentsPlaceOf("exp:2/calibration").screen).toBe("calibration");
	for (const id of ["exp:1/c1/v2/3", "scratch/c1/v2/1"])
		expect(experimentsPlaceOf(id)).toEqual({ screen: "sample", id });
	expect(experimentsPlaceOf(LABS_ADDRESS)).toEqual({ screen: "labs" });
	expect(experimentsPlaceOf("tone-fix")).toEqual({
		screen: "lab",
		name: "tone-fix",
	});
	expect(isExperimentsAddress("tone-fix")).toBe(false);
	expect(isExperimentsAddress("")).toBe(false);
});

test("an experiment alone opens on its newest version there is something to read of: its result, or its replays", () => {
	const firstOf = (versions: typeof experiment.versions) =>
		firstPlaceOf({ ...experiment, versions });
	const compared = { experiment: 1, comparison: 3 };
	expect(firstPlaceOf(experiment)).toEqual(compared);
	expect(firstOf([...experiment.versions, versionNamed("v4")])).toEqual(
		compared,
	);
	expect(
		firstOf([...experiment.versions, versionNamed("v4", { unjudged: true })]),
	).toEqual({ experiment: 1, version: "v4" });
	expect(firstOf([versionNamed("original")])).toBeUndefined();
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

test("as many panels as the window has room for, the deepest always among them", () => {
	expect([2560, 1900, 1899, 900, 899].map(roomIn)).toEqual([3, 3, 2, 2, 1]);
	const [list, version, one] = [
		{ experiment: 1 },
		{ experiment: 1, comparison: 3 },
		{ experiment: 1, comparison: 3, pair: "p1" },
	];
	expect([list, version, one].map((place) => panesAt(place, 1))).toEqual([
		["versions"],
		["version"],
		["case"],
	]);
	expect([list, version, one].map((place) => panesAt(place, 2))).toEqual([
		["versions", "version"],
		["versions", "version"],
		["version", "case"],
	]);
	for (const place of [list, version, one])
		expect(panesAt(place, 3)).toEqual(["versions", "version", "case"]);
});

test("Escape goes out of the case, then of the version where it is alone, then of the experiment", () => {
	const version = { experiment: 1, comparison: 3 };
	const one = { ...version, pair: "p1" };
	expect(placeAbove(one, 1)).toEqual(version);
	expect(placeAbove(version, 1)).toEqual({ experiment: 1 });
	expect(placeAbove({ experiment: 1 }, 1)).toBeUndefined();
	expect(placeAbove(one, 2)).toEqual(version);
	expect(placeAbove(version, 2)).toBeUndefined();
	// with every panel in sight there is nothing to close
	expect(placeAbove(one, 3)).toBeUndefined();
	// the same of one not judged yet
	const replayed = { experiment: 1, version: "v4" };
	expect(placeAbove({ ...replayed, pair: "p1" }, 1)).toEqual(replayed);
	expect(placeAbove(replayed, 1)).toEqual({ experiment: 1 });
});

test("a line moves the two panels beside it, neither under its least; the widths are kept by how many stand there", () => {
	const three = [0.4, 0.3, 0.3];
	const near = (shares: number[]) => shares.map((each) => +each.toFixed(2));
	expect(near(sharesMoved(three, 0, 0.05))).toEqual([0.45, 0.25, 0.3]);
	expect(near(sharesMoved(three, 1, 0.5))).toEqual([0.4, 0.38, 0.22]);
	expect(near(sharesMoved(three, 0, -0.9))).toEqual([0.22, 0.48, 0.3]);
	const kept = new Map([[sharesKeyOf(2), "[0.6,0.4]"]]);
	const storage = { getItem: (key: string) => kept.get(key) ?? null };
	expect(keptShares(2, storage)).toEqual([0.6, 0.4]);
	expect(keptShares(3, storage)).toEqual([1 / 3, 1 / 3, 1 / 3]);
	for (const held of ["[0.6]", "[1,1]", "nonsense", "null"])
		expect(keptShares(2, { getItem: () => held })).toEqual([0.5, 0.5]);
});

test("the pair open stays while others come in before it; one filtered out gives way to the first", () => {
	const listed = [{ id: "p1" }, { id: "p22" }, { id: "p23" }];
	expect(pairShown(listed.slice(1), undefined, undefined)).toBe("p22");
	expect(pairShown(listed, undefined, "p22")).toBe("p22");
	expect(pairShown(listed, "p23", "p22")).toBe("p23");
	expect(pairShown(listed, "p9", undefined)).toBe("p1");
	// none listed yet: the one asked for is waited for
	expect(pairShown([], "p9", "p1")).toBe("p9");
});

test("a step goes to the pair after or before as the cases are listed, and not past either end", () => {
	const pairs = [{ id: "p4" }, { id: "p1" }, { id: "p9" }];
	expect(pairAfter(pairs, "p4", 1)).toBe("p1");
	expect(pairAfter(pairs, "p1", -1)).toBe("p4");
	expect(pairAfter(pairs, "p9", 1)).toBeUndefined();
	expect(pairAfter(pairs, "p4", -1)).toBeUndefined();
});
