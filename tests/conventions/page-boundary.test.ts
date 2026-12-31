// The boundary between the page and the machinery (page-apart, section 3), held on the values imported, followed to the
// end; types alone are free. What answers the page (`page/`, every `<feature>/reading/`) reads the records and works out
// what is shown: it reaches nothing that writes, sends or starts work. A breach is printed as its chain of files.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { STILL_HANDED_ON } from "../../apps/gbench/src/page/still-handed-on";
import {
	PAGE_ROUTES,
	routesUnknown,
} from "../../tools/page-proofs/page-addresses";

const repoRoot = resolve(import.meta.dir, "../..");
const SOURCES = "apps/gbench/src";
const READER = `${SOURCES}/records/reader.ts`;
/** The machinery's one file that knows of the page: it starts its thread. */
const STARTS_THE_PAGE = `${SOURCES}/instance/index.ts`;

/** What the page's side may take of the two clients of a server: names that send nothing. */
const SENDS_NOTHING: Record<string, readonly string[]> = {
	"@graph-bench/langgraph": [
		"ChatMessages",
		"ChatUsage",
		"ChatReplies",
		"ChatRequest",
	],
	// what a captured reply and a copied context are read with
	"@graph-bench/anthropic": ["AnthropicMessages", "ASKED_INSTEAD"],
};

/** The capture hooks' sources, embedded as text (`capture/reading/hook-build.ts`): read, never run. */
const HOOK_SOURCES = "apps/gbench/capture/";

const isCode = (path: string) => /\.tsx?$/.test(path);
const isTestOrFixture = (path: string) =>
	/\.(test|fixture|d)\.tsx?$/.test(path);
const inPage = (path: string) => path.startsWith(`${SOURCES}/page/`);
const inReading = (path: string) =>
	new RegExp(`^${SOURCES}/[a-z-]+/reading/`).test(path);
const inRecords = (path: string) => path.startsWith(`${SOURCES}/records/`);

const files = readdirSync(join(repoRoot, SOURCES), { recursive: true })
	.map((name) => `${SOURCES}/${String(name).replaceAll("\\", "/")}`)
	.filter((path) => isCode(path) && !isTestOrFixture(path));
const ofThePagesSide = files.filter((path) => inPage(path) || inReading(path));

const textOf = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const transpilers = {
	ts: new Bun.Transpiler({ loader: "ts" }),
	tsx: new Bun.Transpiler({ loader: "tsx" }),
};

/** The file a relative import lands on, from the repository's root. */
function fileAt(from: string, specifier: string): string {
	const path = resolve(repoRoot, dirname(from), specifier);
	const found = [
		path,
		`${path}.ts`,
		`${path}.tsx`,
		join(path, "index.ts"),
	].find((each) => existsSync(each) && statSync(each).isFile());
	return relative(repoRoot, found ?? path).replaceAll("\\", "/");
}

/** What a file takes as values, dynamic imports included: files of the repository, and packages by their names. */
function valuesImported(path: string): string[] {
	const transpiler = transpilers[path.endsWith("x") ? "tsx" : "ts"];
	return transpiler
		.scanImports(textOf(path))
		.map(({ path: specifier }) =>
			specifier.startsWith(".") ? fileAt(path, specifier) : specifier,
		);
}

/** The names a file takes as values from a package; `*` for the whole of it. */
function namesTaken(path: string, specifier: string): string[] {
	const statements = textOf(path).matchAll(
		/\b(?:import|export)\s+(type\s+)?([^;]*?)\s+from\s+["']([^"']+)["']/g,
	);
	const taken = [...statements]
		.filter(([, isType, , from]) => !isType && from === specifier)
		.flatMap(([, , names = ""]) => {
			const listed = /^\{([\s\S]*)\}$/.exec(names)?.[1];
			if (listed === undefined) return ["*"];
			return listed
				.split(",")
				.map((name) => name.trim())
				.filter((name) => name && !name.startsWith("type "))
				.map((name) => name.split(/\s+as\s+/)[0] as string);
		});
	// taken by `import(…)`, or for its effects alone
	return taken.length ? taken : ["*"];
}

/** Why the page's side may not take `to` from `from`; undefined where it may. */
function breachOf(from: string, to: string): string | undefined {
	if (to.startsWith("@graph-bench/page/"))
		return inPage(from) ? undefined : "the page's assets are page/'s alone";
	if (to === "@graph-bench/contracts") return undefined;
	if (to.startsWith("@graph-bench/")) {
		const others = namesTaken(from, to).filter(
			(name) => !SENDS_NOTHING[to]?.includes(name),
		);
		return others.length
			? `${others.join(", ")}: not among what sends nothing`
			: undefined;
	}
	if (!to.startsWith("apps/") && !to.startsWith("packages/")) return undefined;
	if (to.startsWith(`${SOURCES}/lib/`) || inReading(to)) return undefined;
	if (to.startsWith(HOOK_SOURCES) && !isCode(to)) return undefined;
	if (inPage(to))
		return inPage(from) ? undefined : "nothing outside page/ knows of it";
	if (inRecords(to))
		return to === READER ||
			(inRecords(from) && to !== `${SOURCES}/records/index.ts`)
			? undefined
			: "the records are read through records/reader.ts";
	return "the machinery's";
}

/** Every way from the page's side to what it may not reach, each as its chain of files. */
function breaches(): string[] {
	const found: string[] = [];
	const cameFrom = new Map<string, string | undefined>(
		ofThePagesSide.map((path) => [path, undefined]),
	);
	const chainTo = (path: string): string[] => {
		const before = cameFrom.get(path);
		return [...(before ? chainTo(before) : []), path];
	};
	// a map goes on over what is added to it meanwhile
	for (const from of cameFrom.keys())
		for (const to of valuesImported(from)) {
			const why = breachOf(from, to);
			if (why) found.push(`${[...chainTo(from), to].join(" -> ")} (${why})`);
			else if (isCode(to) && !cameFrom.has(to)) cameFrom.set(to, from);
		}
	return found;
}

test("what answers the page reaches nothing that writes, sends or starts work", () => {
	expect(ofThePagesSide.some(inPage)).toBe(true);
	expect(breaches()).toEqual([]);
});

test("nothing outside page/ imports it, but the instance, which starts it", () => {
	const others = files
		.filter((path) => !inPage(path) && path !== STARTS_THE_PAGE)
		.flatMap((path) =>
			valuesImported(path)
				.filter(inPage)
				.map((to) => `${path} -> ${to}`),
		);
	expect(others).toEqual([]);
});

test("on the page's side the records are a RecordsReader, and nothing asks whether they can be written", () => {
	const withoutComments = (text: string) =>
		text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
	const writers = ofThePagesSide.filter((path) =>
		/\bRecords\b|\bcanWrite\b/.test(withoutComments(textOf(path))),
	);
	expect(writers).toEqual([]);
});

/** The machinery's for good: a write, or what sends. */
const HANDED_ON_FOR_GOOD = ["/api/labs/:name/run"];

test("every address of the page is answered in page/, or listed in STILL_HANDED_ON", () => {
	const answeredInPage = files
		.filter((path) => inPage(path) && !path.endsWith("/still-handed-on.ts"))
		.map(textOf)
		.join("\n");
	const unanswered = PAGE_ROUTES.filter(
		(route) =>
			!STILL_HANDED_ON.includes(route) &&
			!HANDED_ON_FOR_GOOD.includes(route) &&
			!answeredInPage.includes(`"${route}"`),
	);
	expect(unanswered).toEqual([]);
	// and those are all of them: the server names no other
	expect(routesUnknown(repoRoot)).toEqual([]);
	expect(
		STILL_HANDED_ON.filter((route) => !PAGE_ROUTES.includes(route)),
	).toEqual([]);
});
