// What Claude Code must be allowed to do for a run to go on alone: one prompt at night ends it. Read from its settings
// files, before anything is spent; a run started with prompts off has nothing to ask, which no file says, so what is missing
// is told and never refused.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

interface Settings {
	permissions?: { allow?: unknown; defaultMode?: unknown };
}

/** The git verbs making a version needs in the work folder; none reaches a remote or rewrites history (T72b). */
const VERSION_MAKING_GIT = [
	"add",
	"commit",
	"diff",
	"status",
	"log",
	"rev-parse",
];

/** The modes that never ask. */
const ASKS_NOTHING = ["bypassPermissions", "auto"];

function settingsIn(path: string): Settings | undefined {
	if (!existsSync(path)) return undefined;
	try {
		return JSON.parse(readFileSync(path, "utf8")) as Settings;
	} catch {
		return undefined;
	}
}

/** A folder as a rule names it whole: `//c/…`, `//home/…`. */
const wholeRuleOf = (folder: string): string =>
	`/${folder.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`)}`;

/**
 * V5-m10: the agent's own home, where its `~` points: the folder its configuration stands in (`<home>/.claude`); none
 * when it is configured elsewhere. Never the bench's process home, which a test or another user's instance changes.
 */
const agentHomeOf = (configFolder: string): string | undefined =>
	basename(configFolder) === ".claude" ? dirname(configFolder) : undefined;

/** The same, shorter under the agent's home: `~/…`. */
export function ruleOf(folder: string, home: string | undefined): string {
	const rule = wholeRuleOf(folder);
	const under = home && wholeRuleOf(home);
	return under && rule.startsWith(`${under}/`)
		? `~${rule.slice(under.length)}`
		: rule;
}

/** The folder a rule opens whole: `Read(~/a/**)` → `//c/Users/…/a`. */
const folderOpened = (rule: string, home: string): string | undefined =>
	/\((.+)\/\*\*\)$/
		.exec(rule.replaceAll("\\", "/"))?.[1]
		?.replace(/^~/, wholeRuleOf(home));

/**
 * The rules missing for an agent on its own: the bench's command, the git lines it is given for the folder its versions are
 * written in (making it, while it is not there, and in it only what making a version needs, each its own rule: nothing
 * reaching a remote or rewriting history, T72b), that folder, the judges' files; in
 * the words of the settings file, none when nothing would ask. Launching the judges asks for nothing.
 */
export function permissionsMissing(
	/** The project's folder, and the agent's own configuration folder. */
	{ folder, configFolder }: { folder: string; configFolder: string },
	/** `typed`: the work folder as the printed lines name it; `formerJudges`: where a comparison begun before T96 #11 goes on. */
	folders: {
		judges: string;
		work: string;
		typed: string;
		formerJudges?: string;
	},
	/** The bench as the agent runs it: `gbench`, or `npx -y graph-bench@<version>`. */
	command = "gbench",
): string[] {
	const read = [
		join(configFolder, "settings.json"),
		join(folder, ".claude", "settings.json"),
		join(folder, ".claude", "settings.local.json"),
	].flatMap((path) => settingsIn(path)?.permissions ?? []);
	if (read.some((each) => ASKS_NOTHING.includes(String(each.defaultMode))))
		return [];
	const allowed = read
		.flatMap((each) => (Array.isArray(each.allow) ? each.allow : []))
		.map(String);
	const home = agentHomeOf(configFolder);
	const work = ruleOf(folders.work, home);
	const isAllowed = (tool: string, isFor: (rule: string) => boolean) =>
		allowed.some(
			(rule) =>
				rule === tool ||
				// of a file tool it opens the project's folder alone, where none of these is
				(tool === "Bash" && rule === "Bash(*)") ||
				(rule.startsWith(`${tool}(`) && isFor(rule)),
		);
	const opens = (folder: string) => (rule: string) => {
		const opened = folderOpened(rule, home ?? homedir());
		return (
			opened !== undefined && `${wholeRuleOf(folder)}/`.startsWith(`${opened}/`)
		);
	};
	// `Bash(npx *)` and `Bash(gbench:*)`: what stands before the star begins the command
	const begins = (typed: string) => (rule: string) =>
		`${typed} `.startsWith(
			`${rule.slice("Bash(".length, -1).replace(/(:| )?\*$/, "")} `,
		);
	const gitLines = [
		...(existsSync(folders.work) ? [] : ["git worktree add"]),
		...VERSION_MAKING_GIT.map((verb) => `git -C ${folders.typed} ${verb}`),
	];
	return [
		...(isAllowed("Bash", begins(command)) ? [] : [`Bash(${command}:*)`]),
		...gitLines
			.filter((line) => !isAllowed("Bash", begins(line)))
			.map((line) => `Bash(${line}:*)`),
		...(isAllowed("Read", opens(folders.work)) ? [] : [`Read(${work}/**)`]),
		...(isAllowed("Edit", opens(folders.work)) ? [] : [`Edit(${work}/**)`]),
		...[folders.judges, folders.formerJudges].flatMap((judges) =>
			judges === undefined
				? []
				: ["Read", "Edit"]
						.filter((tool) => !isAllowed(tool, opens(judges)))
						.map((tool) => `${tool}(${ruleOf(judges, home)}/**)`),
		),
	];
}
