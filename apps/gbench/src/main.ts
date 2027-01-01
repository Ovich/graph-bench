import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { VerbAnswer, VerbName, VerbRequest } from "@graph-bench/contracts";
import { Capture, realCaptureServices, recordAppAnswer } from "./capture";
import { discoveryOff, runningServers, serverFolderServing } from "./discovery";
import {
	doctor,
	doctorText,
	MalformedServerAddress,
	refusedAddressNextOf,
} from "./doctor";
import {
	endPanel,
	nextRequestText,
	ONLY_THE_PANEL,
	PANEL_DONE,
	PANEL_NEXT,
	PANEL_PLACE_KEY,
	PANEL_STOPPED,
	PANEL_VERB,
	panelAnswer,
	saidDone,
	servePanel,
	toldPanel,
} from "./experiment";
import { feedbackAnswer, withReminder } from "./feedback";
import {
	HUB_SERVE_VERB,
	Hub,
	type HubState,
	hubSkipped,
	openUrlOf,
	placeUrlOf,
	projectsText,
	serveHub,
	startsHub,
} from "./hub";
import {
	bareBriefData,
	Instance,
	LAUNCH_VERB,
	launchSelf,
	SERVE_VERB,
	serveInstance,
	spawnSelf,
	stopAnswerOf,
	verbFailureAnswer,
} from "./instance";
import { serveScripts } from "./lib/check-scripts";
import { EXIT, printAnswer, refusalAnswer } from "./lib/cli-output";
import {
	invokedCommand,
	invokedLine,
	notRunnableLine,
	typedCommandLine,
} from "./lib/command-lines";
import {
	filesNamed,
	readGivenText,
	UnreadableGivenFile,
} from "./lib/given-text";
import { LOGGED_VERB, runLoggedCommand } from "./lib/logged-command";
import { forgetOuterNpxCall } from "./lib/outer-npx-call";
import { SCRIPT_HOST_VERB } from "./lib/script-host";
import { NO_ENV_FILE, tookEnvFile } from "./lib/self-command";
import {
	keyFileOf,
	labSendsOf,
	sendEnvOf,
	sendKeyOf,
	sendsLineOf,
} from "./lib/send-key";
import {
	gbenchWordsOf,
	okRefusalOf,
	type ParsedCommand,
	parseCommand,
	usageText,
	verbHelpText,
} from "./lib/verb-table";
import { GBENCH_VERSION } from "./lib/version";
import { type OpenedProject, Project } from "./project";
import { Records } from "./records";

/** `--input` values the instance resolves itself (see-graph#D16); any other `@<path>` is a file. */
const INPUT_ALIASES = ["@example", "@last"];
/** The flags that may read stdin (`-`); one command reads it once (run-config#1254). */
const STDIN_FLAGS = [
	"input",
	"input-file",
	"value",
	"value-file",
	"state-file",
	"config-file",
	"from-request",
	"patch",
	"why-file",
];

type HubOutcome = { url: string } | { unavailable: string } | null;

/** The index started or joined beside the verb (index#1242 §4.4); null for the verbs exempt from it, and in CI. */
let hubOnce: Promise<HubOutcome> = Promise.resolve(null);

const hubLine = (hub: NonNullable<HubOutcome>) =>
	"url" in hub ? `index ${hub.url}` : `index: not running (${hub.unavailable})`;

async function projectsAnswer(
	address: string,
	flags: ParsedCommand["flags"],
): Promise<VerbAnswer> {
	if (typeof flags.forget === "string") {
		const forgot = await Hub.forgetHome(
			flags.forget,
			typeof flags.ok === "string" && flags.ok.trim() !== "",
		);
		if ("refused" in forgot)
			return refusalAnswer("projects", address, forgot.refused, forgot.next);
		return answerOfProjects(address, forgot.text, {}, ["gbench projects"]);
	}
	const listing = await Hub.list();
	const gone = listing.projects.filter((entry) => entry.folderGone);
	return answerOfProjects(address, projectsText(listing), listing, [
		...gone.slice(0, 1).map((entry) => Hub.forgetLineOf(entry.key)),
		"gbench",
	]);
}

const answerOfProjects = (
	address: string,
	text: string,
	data: unknown,
	next: string[],
): VerbAnswer => ({
	kind: "projects",
	address,
	text,
	data,
	truncated: false,
	next,
	exit: EXIT.done,
});

async function hubAnswer(address: string, args: string[]): Promise<VerbAnswer> {
	if (args[0] !== "stop" || args.length > 1)
		return refusalAnswer("hub", address, "hub takes one word: stop", [
			"gbench hub stop",
		]);
	const outcome = await Hub.stop();
	return {
		kind: "hub",
		address,
		text: `hub ${outcome}`,
		data: { stopped: outcome === "stopped" },
		truncated: false,
		next: ["gbench"],
		exit: EXIT.done,
	};
}

/** The bare verb (see-graph#D23): start or join, print the page's address, then the instance's brief, attaching `serverUrl` if given. */
async function startOrJoinAnswer(
	folder: string,
	address: string,
	serverUrl: string | undefined,
): Promise<VerbAnswer> {
	// Records from a newer gbench are refused before an instance starts on them (D10, R3).
	const refusal = Instance.recordsRefusal(folder);
	if (refusal) return refusal;
	const instance = await Instance.startOrJoin(folder);
	const hub = await hubOnce;
	const keyFile = keyFileOf(Records.recordsFolderOf(folder));
	const labSends = labSendsOf(sendEnvOf(process.env, keyFile));
	const brief = await Instance.call(folder, "brief", {
		verb: "brief",
		args: serverUrl === undefined ? [] : [serverUrl],
		flags: {},
		folder,
	});
	// CLI decision 13: the brief's version line first of all, the page's address after
	const [versionLine, ...briefLines] = brief.text.split("\n");
	const lines = [
		versionLine,
		...(instance.restarted ? [instance.restarted] : []),
		...(instance.portMoved ? [instance.portMoved] : []),
		...instance.notGathered,
		// the human's link: by way of the index it answers when this bench has ended since, and starts it again
		`page ${hub && "url" in hub ? openUrlOf(hub.url, folder) : instance.url}${instance.started ? "" : " (joined)"}`,
		`instance port ${instance.port}`,
		...(hub ? [hubLine(hub)] : []),
		...briefLines,
		// key-per-send#1251: last, as a send from this shell would go
		sendsLineOf(labSends, keyFile),
	];
	return {
		kind: "instance",
		address,
		text: lines.join("\n"),
		data: {
			port: instance.port,
			url: instance.url,
			started: instance.started,
			index: hub && "url" in hub ? hub.url : null,
			...bareBriefData(brief.data, labSends),
		},
		truncated: false,
		next: brief.next.length > 0 ? brief.next : ["gbench doctor"],
		// v3-F17, PD42: the bare verb is never refused; a refusal its brief carries is said there, with its next: lines
		exit: brief.exit === EXIT.refused ? EXIT.done : brief.exit,
	};
}

async function stopAnswer(
	folder: string,
	address: string,
): Promise<VerbAnswer> {
	return stopAnswerOf(await Instance.stop(folder), address);
}

const hubWords = (hub: HubState): string =>
	"otherHome" in hub
		? `index: none for this home; port ${hub.port} serves the index of ${hub.otherHome}`
		: hub.running
			? `index ${hub.url} (running, ${hub.version})`
			: `index ${hub.url}: not running${hub.heldBy === null ? "; any verb starts it" : ` (port held by pid ${hub.heldBy})`}`;

async function doctorAnswer(
	folder: string,
	address: string,
	url: string | undefined,
): Promise<VerbAnswer> {
	const report = await doctor(folder, { url, from: process.cwd() }).catch(
		(error: unknown) => {
			if (error instanceof MalformedServerAddress) return error;
			throw error;
		},
	);
	if (report instanceof MalformedServerAddress)
		return refusalAnswer(
			"doctor",
			address,
			report.message,
			refusedAddressNextOf(folder),
		);
	const hub = hubSkipped() ? null : await Hub.state();
	// T56, T59a: what a start did that no brief or page said yet is this doctor's
	const saidOnce = Records.readFor(folder, {}, (records) =>
		Records.takeSaidOnce(records.project.recordsFolder),
	);
	return {
		kind: "doctor",
		address,
		text: [
			doctorText(report),
			...(saidOnce ? [saidOnce] : []),
			hub
				? hubWords(hub)
				: "index: off here (GBENCH_NO_HUB, CI, or a GBENCH_HOME of its own with no GBENCH_PORT for its index)",
		].join("\n"),
		data: {
			hub,
			servers: report.servers,
			instance: report.instance,
			newerVersion: report.newerVersion ?? null,
			langgraphConfig: report.langgraphConfig,
			keyRedacted: report.keyRedacted?.kind ?? null,
			labSends: report.labSends,
		},
		truncated: false,
		next: report.next,
		exit: report.anyServerDown ? EXIT.serverUnreachable : EXIT.done,
	};
}

function helpAnswer(command: ParsedCommand, address: string): VerbAnswer {
	const { entry } = command;
	const text = entry.verb ? verbHelpText(entry) : usageText();
	return {
		kind: "help",
		address,
		text,
		data: { usage: text },
		truncated: false,
		next: [entry.verb && entry.verb !== "doctor" ? "gbench --help" : "gbench"],
		exit: EXIT.done,
	};
}

function versionAnswer(address: string): VerbAnswer {
	return {
		kind: "version",
		address,
		text: `gbench ${GBENCH_VERSION}`,
		data: { version: GBENCH_VERSION },
		truncated: false,
		next: [],
		exit: EXIT.done,
	};
}

/** `--input-file`, `--input -`, `--input '@<path>'` (and the same for `--value`) read into the request's text. */
async function givenText(
	flags: Record<string, string | boolean>,
	name: "input" | "value",
	aliases: string[],
): Promise<string | undefined> {
	const fromFile = flags[`${name}-file`];
	const inline = flags[name];
	delete flags[`${name}-file`];
	if (typeof fromFile === "string") return readGivenText(fromFile);
	if (inline === "-") {
		delete flags[name];
		return readGivenText("-");
	}
	if (
		typeof inline === "string" &&
		inline.startsWith("@") &&
		!aliases.includes(inline)
	) {
		delete flags[name];
		return readGivenText(inline.slice(1));
	}
	return undefined;
}

async function instanceAnswer(
	command: ParsedCommand,
	folder: string,
	address: string,
	typed: string[],
): Promise<VerbAnswer> {
	const verb = command.entry.answeredBy;
	if (!verb) throw new Error(`${command.entry.verb} is not the instance's`);
	const flags = { ...command.flags };
	delete flags.json;
	delete flags.pretty;
	try {
		// call-labs#D20: `--patch <file|->` read here, the instance handed its text
		const { patch } = flags;
		delete flags.patch;
		// `--why-file <file|->`: a long reason read here, out of the shell's quoting
		const whyFile = flags["why-file"];
		delete flags["why-file"];
		if (typeof whyFile === "string") flags.why = await readGivenText(whyFile);
		// run-config#1254: stdin can be read once; two `-` sources in one command are refused
		const stdinFlags = STDIN_FLAGS.filter((name) => flags[name] === "-");
		if (stdinFlags.length + (command.args[0] === "-" ? 1 : 0) > 1)
			return refusalAnswer(
				verb,
				address,
				`stdin (-) can be read once; given to ${stdinFlags.map((name) => `--${name}`).join(", ")}`,
				[`gbench ${verb} --help`],
			);
		// grades#1252: a run's default case is its --input-file's name, kept before givenText reads the file
		const inputFile =
			typeof flags["input-file"] === "string" ? flags["input-file"] : undefined;
		const request: VerbRequest = {
			verb,
			args: command.args,
			flags,
			folder,
			callerFolder: process.cwd(),
			inputText:
				typeof patch === "string"
					? await readGivenText(patch)
					: await givenText(flags, "input", INPUT_ALIASES),
			valueText: await givenText(flags, "value", []),
		};
		if (inputFile) request.inputFile = inputFile;
		// CLI decision 10: `--seed <file>` read here; a run's address stays in the flag
		if (typeof flags.seed === "string" && existsSync(flags.seed))
			request.seedText = await readGivenText(flags.seed);
		// run-node#1247: `--state-file <path>` read here, the instance handed its text
		const stateFile = flags["state-file"];
		delete flags["state-file"];
		if (typeof stateFile === "string")
			request.stateText = await readGivenText(stateFile);
		// run-config#1254: `--config-file <path|->` read here, the instance handed its text
		const configFile = flags["config-file"];
		// NEW-20: '@last' is no file: the instance reads the graph's last run's config
		if (configFile !== "@last") delete flags["config-file"];
		if (typeof configFile === "string" && configFile !== "@last")
			request.configText = await readGivenText(configFile);
		// from-request#1255: `lab --from-request <path|->` read here, the instance handed its text; the flag stays
		const fromRequest = flags["from-request"];
		const several =
			verb === "lab" &&
			typeof fromRequest === "string" &&
			(fromRequest === "-"
				? ["-"]
				: filesNamed([fromRequest, ...command.args]));
		if (
			several &&
			(several[0] !== fromRequest || several.length > 1 || flags.why)
		)
			request.files = await Promise.all(
				several.map(async (path) => ({
					path: path === "-" ? "stdin" : path,
					text: await readGivenText(path),
				})),
			);
		else if (verb === "lab" && typeof fromRequest === "string") {
			request.inputText = await readGivenText(fromRequest);
			request.inputFile = fromRequest;
		}
		// a file or a folder is found where it was typed, not from the project's folder
		if (
			(verb === "start" || verb === "try" || verb === "finish") &&
			command.args[0]
		) {
			request.args = [resolve(command.args[0]), ...command.args.slice(1)];
			request.typed = command.args[0];
		}
		if (verb === "start" && process.env.CLAUDECODE) {
			request.agentConfig =
				process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
			request.agentCommand = invokedCommand();
		}
		// fixes#D16 (v2-F2): Activity echoes the line as typed, a file by its real path, from the folder it was typed in
		const typedLine = typedCommandLine(typed, process.cwd());
		if (typedLine) request.command = typedLine;
		// key-per-send#1251: a send carries this shell's key, else the project's own, for that act only
		if (verb === "resend")
			request.send = sendKeyOf(
				sendEnvOf(process.env, keyFileOf(Records.recordsFolderOf(folder))),
			);
		return await Instance.call(folder, verb, request);
	} catch (error) {
		if (!(error instanceof UnreadableGivenFile)) throw error;
		return refusalAnswer(verb, address, error.message, [
			`gbench ${verb} --help`,
		]);
	}
}

/** The project a command is run for, by the name its page says. */
const addressOf = (folder: string) => `gbench://${Records.displayName(folder)}`;

/** The verbs that make a project of a folder in no repository: attaching a server to it, recording there. */
const MAKES_PROJECT = new Set(["attach", "record"]);

/** T99: the server folder below `folder` that `url` reaches, by the running servers; none with discovery off. */
async function servingFolderOf(
	url: string,
	folder: string,
): Promise<string | undefined> {
	if (discoveryOff()) return undefined;
	const running = await runningServers().catch(() => []);
	return serverFolderServing(url, folder, running);
}

async function answerOf(
	typed: string[],
	{ folder, isOutside }: OpenedProject,
): Promise<VerbAnswer> {
	const address = addressOf(folder);
	const command = parseCommand(typed);
	if ("refused" in command)
		return refusalAnswer("refused", address, command.refused, [
			command.instead,
		]);
	const { entry, flags } = command;
	if (flags.help) return helpAnswer(command, address);
	if (flags.version === true) return versionAnswer(address);
	if (entry.verb === "projects") return projectsAnswer(address, flags);
	if (entry.verb === "hub") return hubAnswer(address, command.args);
	if (entry.verb === "feedback")
		return feedbackAnswer({ folder, address, args: command.args, flags });
	// T15: never a stray project where a command was run by mistake (a temp folder, the home)
	if (isOutside && !MAKES_PROJECT.has(entry.verb))
		return refusalAnswer(
			"refused",
			address,
			`no project here: ${folder} is no repository's and holds no langgraph.json, and nobody keeps a project in the home, the temp folder or a drive's root; run it in your project's folder (gbench projects lists those this home knows)`,
			["gbench projects"],
		);
	// T68c: the root of a repository of several servers opens no project of them all, nor gathers them: run from one
	const fromServers = Project.fromEachServer(
		folder,
		process.cwd(),
		invokedLine(
			typedCommandLine(typed, process.cwd()) ?? notRunnableLine(typed[0]),
		),
	);
	if (fromServers) {
		// T99: `doctor --url` asks of one server: run where it serves, when its running server tells which folder that is
		const asked =
			entry.verb === "doctor" && typeof flags.url === "string"
				? flags.url
				: undefined;
		const served = asked && (await servingFolderOf(asked, folder));
		if (asked && served) return doctorAnswer(served, addressOf(served), asked);
		return refusalAnswer(
			"refused",
			address,
			fromServers.refused,
			fromServers.next,
		);
	}
	// T73: a line lacking the person's yes is refused from the line alone: no instance started to refuse it
	const withoutOk = okRefusalOf(entry.verb, command.args, flags);
	if (withoutOk)
		return refusalAnswer(entry.verb, address, withoutOk.why, withoutOk.next);
	if (startsHub(entry.verb)) hubOnce = Hub.ensure();
	if (command.command) {
		// the app's tree ends with this process (T43): the hub, started beside the verb, is up before it, never in it
		await hubOnce.catch(() => null);
		return recordAppAnswer(
			{
				folder,
				address,
				command: command.command,
			},
			() =>
				Instance.call(folder, "record", {
					verb: "record",
					args: [],
					flags: {},
					folder,
				}),
			// the first line at once, before the app's own; out of a `--json` envelope's way
			flags.json ? console.error : console.log,
		);
	}
	const panelPlace = process.env[PANEL_PLACE_KEY];
	const startPanel = () => void spawnSelf([PANEL_VERB, folder]);
	if (entry.verb === "judge" && !panelPlace) {
		if (!flags.panel && flags.test === undefined)
			return refusalAnswer(entry.verb, address, ONLY_THE_PANEL, [
				"gbench judge --panel",
			]);
		// the bench up first, in this shell's environment: the panel's has no key
		await Instance.startOrJoin(folder);
		const answer = await panelAnswer(folder, startPanel);
		if (flags.test !== undefined && !answer?.exit)
			return instanceAnswer(command, folder, address, typed);
		if (answer) return answer;
	}
	if (entry.verb === "judge" && panelPlace) {
		const answer = await instanceAnswer(command, folder, address, typed);
		const stop = await toldPanel(panelPlace, Number(flags.exp), answer);
		return stop
			? { ...answer, text: stop, next: [], exit: EXIT.failed }
			: answer;
	}
	// a line that judges has its panel; a run that leaves no process of its own (CI, the tests) starts none
	if (
		!hubSkipped() &&
		!flags.stop &&
		!flags.reset &&
		!flags.only &&
		(entry.verb === "try" || (entry.verb === "finish" && flags.confirm))
	) {
		await Instance.startOrJoin(folder);
		// why it could not is said; the line's replays are worth having all the same
		const answer = await panelAnswer(folder, startPanel);
		if (answer?.exit) process.stderr.write(`${answer.text}\n`);
	}
	if (entry.answeredBy) return instanceAnswer(command, folder, address, typed);
	if (entry.verb === "capture")
		return Capture.answer(
			{ folder, from: process.cwd(), address, args: command.args, flags },
			realCaptureServices(),
		);
	if (entry.verb === "doctor")
		return doctorAnswer(
			folder,
			address,
			typeof flags.url === "string" ? flags.url : undefined,
		);
	return flags.stop
		? stopAnswer(folder, address).finally(async () => {
				if (!Instance.isUp(folder)) await endPanel(folder).catch(() => {});
			})
		: startOrJoinAnswer(folder, address, command.args[0]);
}

/**
 * An answer's place on the page, by way of the index: it opens when the bench has ended since, and starts it. The bench's
 * own address where no index of this home runs. A browser keeps what stands after the `#` when it is sent on.
 */
function withPage(
	answer: VerbAnswer,
	hub: HubOutcome,
	folder: string,
): VerbAnswer {
	const { page } = answer;
	if (!page) return answer;
	const address =
		hub && "url" in hub
			? placeUrlOf(
					hub.url,
					folder,
					Instance.home(),
					page.slice(page.indexOf("#") + 1),
				)
			: page;
	const label =
		answer.kind === "start" ? "open it for the person: " : "page".padEnd(14);
	return {
		...answer,
		page: address,
		text: `${answer.text}\n  ${label}${address}`,
	};
}

/** What this command says on its way, before its answer: read by the agent too. */
function heardOnStderr(): string[] {
	const heard: string[] = [];
	const write = process.stderr.write.bind(process.stderr);
	process.stderr.write = ((chunk: string | Uint8Array, ...rest: []) => {
		heard.push(
			typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk),
		);
		return write(chunk, ...rest);
	}) as typeof process.stderr.write;
	return heard;
}

/** The command and all it printed, for the page's Activity; one that can't be kept has answered all the same. */
function keepForPage(folder: string, answer: VerbAnswer, output: string): void {
	// as typed, a note holds what was left out of it: its cleaned text has a page of its own
	if (typed[0] === "feedback") return;
	try {
		Records.keepCommand(Records.recordsFolderOf(folder), {
			command:
				typedCommandLine(typed, process.cwd()) ??
				["gbench", ...typed].join(" "),
			output,
			exit: answer.exit,
			address: answer.address,
			isAct:
				answer.kind !== "help" && Instance.isAct(typed[0] as VerbName, answer),
			...(process.env[PANEL_PLACE_KEY] ? { by: "panel" as const } : {}),
		});
	} catch {}
}

// every process this one starts, whatever the verb, runs without the npm exec call that started gbench (V3-8)
forgetOuterNpxCall();
const typed = process.argv.slice(2);
if (typed[0] === SERVE_VERB) {
	const project = resolve(typed[1] ?? process.cwd());
	await serveInstance(project, typed[2] ?? project);
} else if (typed[0] === HUB_SERVE_VERB) {
	serveHub(Number(typed[1]));
} else if (typed[0] === LOGGED_VERB) {
	runLoggedCommand(typed[1] ?? "", typed[2] ?? "");
} else if (typed[0] === SCRIPT_HOST_VERB) {
	await serveScripts(resolve(typed[1] ?? ""), Number(typed[2]));
} else if (typed[0] === PANEL_VERB) {
	const at = resolve(typed[1] ?? "");
	await servePanel(at, {
		isUp: () => Instance.isUp(at),
		stopped: (n, why) =>
			Instance.callIfUp(at, "judge", {
				verb: "judge",
				args: [],
				flags: { [PANEL_STOPPED]: why, exp: String(n) },
				folder: at,
			}),
	});
	process.exit();
} else if (typed[0] === PANEL_NEXT) {
	console.log(await nextRequestText(process.env[PANEL_PLACE_KEY] ?? ""));
} else if (typed[0] === PANEL_DONE) {
	await saidDone(
		process.env[PANEL_PLACE_KEY] ?? "",
		Number(typed[1]),
		typed.slice(2).join(" "),
	);
	console.log("noted");
} else if (typed[0] === LAUNCH_VERB) {
	process.stdout.write(String(launchSelf(typed.slice(1))));
} else if (tookEnvFile(process.cwd())) {
	process.stderr.write(
		`refused: bun read this folder's .env into gbench, and the servers it starts would inherit it; run it as: bun ${NO_ENV_FILE} ${Bun.main} ${typed.join(" ")}\n`,
	);
	process.exitCode = EXIT.refused;
} else {
	const heard = heardOnStderr();
	// node-replay T14: the project never depends on which of its folders the command runs in; said when not this one
	const project = Project.opened(process.cwd(), Instance.wasStartedIn);
	if (project.folder !== resolve(process.cwd()))
		process.stderr.write(`project ${project.folder} (${project.why})\n`);
	const answer = await answerOf(typed, project).catch((error) =>
		verbFailureAnswer(error, addressOf(project.folder), typed),
	);
	// the hub's start, begun beside the verb, is done before the process ends (it never fails the verb)
	const hub = await hubOnce.catch(() => null);
	const placed = withPage(answer, hub, project.folder);
	printAnswer(
		// the judging panel and its judges are handed their work, and nothing beside it
		process.env[PANEL_PLACE_KEY]
			? placed
			: withReminder(placed, typed, Records.recordsFolderOf(project.folder)),
		gbenchWordsOf(typed),
		(printed) =>
			keepForPage(project.folder, answer, `${heard.join("")}${printed}`),
	);
}
