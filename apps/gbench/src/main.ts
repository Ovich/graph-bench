import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { VerbAnswer, VerbRequest } from "@graph-bench/contracts";
import { Capture, realCaptureServices } from "./capture";
import { doctor, doctorText, MalformedServerAddress } from "./doctor";
import {
	HUB_SERVE_VERB,
	Hub,
	type HubState,
	hubSkipped,
	serveHub,
	startsHub,
} from "./hub";
import { openUrlOf, placeUrlOf } from "./hub/hub-record";
import { projectsText } from "./hub/projects-text";
import {
	Instance,
	InstanceBusy,
	InstanceSending,
	InstanceTooNew,
	LAUNCH_VERB,
	launchSelf,
	notEndedWords,
	SERVE_VERB,
	type StopOutcome,
	serveInstance,
} from "./instance";
import { serveScripts } from "./lib/check-scripts";
import { EXIT, printAnswer, refusalAnswer } from "./lib/cli-output";
import { gbenchLine, typedCommandLine } from "./lib/command-lines";
import {
	filesNamed,
	readGivenText,
	UnreadableGivenFile,
} from "./lib/given-text";
import { LOGGED_VERB, runLoggedCommand } from "./lib/logged-command";
import { SCRIPT_HOST_VERB } from "./lib/script-host";
import { NO_ENV_FILE, tookEnvFile } from "./lib/self-command";
import { labSendsOf, sendKeyOf, sendsLineOf } from "./lib/send-key";
import {
	goesOn,
	type ParsedCommand,
	parseCommand,
	usageText,
	verbHelpText,
} from "./lib/verb-table";
import { Project } from "./project";
import { Records, RecordsNotCopied } from "./records";
import { GBENCH_VERSION } from "./version";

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

async function projectsAnswer(address: string): Promise<VerbAnswer> {
	const listing = await Hub.list();
	return {
		kind: "projects",
		address,
		text: projectsText(listing),
		data: listing,
		truncated: false,
		next: ["gbench"],
		exit: EXIT.done,
	};
}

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
	const place = Instance.placeOf(folder);
	const instance = await Instance.startOrJoin(folder);
	const hub = await hubOnce;
	const labSends = labSendsOf(process.env);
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
		...instance.upgraded,
		// the human's link: by way of the index it answers when this bench has ended since, and starts it again
		`page ${hub && "url" in hub ? openUrlOf(hub.url, folder) : instance.url}${instance.started ? "" : " (joined)"}`,
		`instance port ${instance.port}`,
		...(place.isEarlier
			? [
					`records of ${place.folder}: this repository's earlier project, opened in place`,
				]
			: []),
		...(place.notOpened.length
			? [
					`earlier records of this repository, not opened: ${place.notOpened.map((each) => `${each.folder} (${each.runs} runs, schema ${each.schema})`).join(", ")}`,
				]
			: []),
		...(hub ? [hubLine(hub)] : []),
		...briefLines,
		// key-per-send#1251: last, from this shell's own environment
		sendsLineOf(labSends),
	];
	return {
		kind: "instance",
		address,
		text: lines.join("\n"),
		data: {
			port: instance.port,
			url: instance.url,
			started: instance.started,
			records: place,
			index: hub && "url" in hub ? hub.url : null,
			brief: { ...(brief.data as object), labSends },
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
	const outcome = await Instance.stop(folder);
	const notEnded = outcome.kind === "not-ended";
	return {
		kind: "instance",
		address,
		text: stopText(outcome),
		data: {
			stopped: outcome.kind === "stopped" || outcome.kind === "ended",
			...(outcome.kind === "ended" || notEnded ? { pid: outcome.pid } : {}),
			...(outcome.kind === "in-use" ? { inUseBy: outcome.by } : {}),
		},
		truncated: false,
		next: notEnded ? [] : ["gbench"],
		exit: notEnded ? EXIT.failed : EXIT.done,
	};
}

function stopText(outcome: StopOutcome): string {
	switch (outcome.kind) {
		case "none":
			return "no instance running";
		case "stopped":
			return "stopped";
		case "in-use":
			return `ended here; the bench stays up for ${outcome.by.map(({ folder, why }) => `${folder} (${why})`).join(", ")}`;
		case "sending":
			return `still sending for ${outcome.for.join(", ")}`;
		case "ended":
			return `stopped pid ${outcome.pid} (not answering)`;
		case "not-ended":
			return notEndedWords(outcome);
	}
}

const hubWords = (hub: HubState): string =>
	hub.running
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
		return refusalAnswer("doctor", address, report.message, [
			"gbench doctor --url http://localhost:2024",
		]);
	const hub = hubSkipped() ? null : await Hub.state();
	return {
		kind: "doctor",
		address,
		text: `${doctorText(report)}\n${hub ? hubWords(hub) : "index: off here (GBENCH_NO_HUB or CI)"}`,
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
			inputText:
				typeof patch === "string"
					? await readGivenText(patch)
					: await givenText(flags, "input", INPUT_ALIASES),
			valueText: await givenText(flags, "value", []),
		};
		if (inputFile) request.inputFile = inputFile;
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
			if (process.env.npm_command === "exec")
				request.agentCommand = `npx -y graph-bench@${GBENCH_VERSION}`;
		}
		// fixes#D16 (v2-F2): Activity echoes the line as typed, a file by its real path
		const typedLine = typedCommandLine(typed, folder);
		if (typedLine) request.command = typedLine;
		// key-per-send#1251: a send carries this shell's key, for that act only
		if (verb === "resend" || verb === "why")
			request.send = sendKeyOf(process.env);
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

async function answerOf(typed: string[], folder: string): Promise<VerbAnswer> {
	const address = addressOf(folder);
	const command = parseCommand(typed);
	if ("refused" in command)
		return refusalAnswer("refused", address, command.refused, [
			command.instead,
		]);
	const { entry, flags } = command;
	if (flags.help) return helpAnswer(command, address);
	if (flags.version === true) return versionAnswer(address);
	if (entry.verb === "projects") return projectsAnswer(address);
	if (entry.verb === "hub") return hubAnswer(address, command.args);
	if (startsHub(entry.verb)) hubOnce = Hub.ensure();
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
		? stopAnswer(folder, address)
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
	return {
		...answer,
		page: address,
		text: `${answer.text}\n  ${"page".padEnd(14)}${address}`,
	};
}

/** The bench went away while it answered, or just before. */
const isCutOff = (error: unknown): boolean =>
	["ECONNRESET", "ConnectionClosed", "ConnectionRefused"].includes(
		String((error as { code?: unknown }).code),
	);

/** A held verb the instance did not answer within its bound is still running (PD33: 3), never a failure (R12). */
function failedAnswer(error: unknown, folder: string): VerbAnswer {
	const address = addressOf(folder);
	// graph-bench-connect#D9: an older CLI refuses a newer instance, naming its version
	if (error instanceof InstanceBusy)
		return {
			kind: "failed",
			address,
			text: error.message,
			data: { failed: error.message, pid: error.pid, port: error.port },
			truncated: false,
			next: ["gbench --stop"],
			exit: EXIT.failed,
		};
	if (error instanceof InstanceSending)
		return {
			kind: "failed",
			address,
			text: error.message,
			data: { failed: error.message },
			truncated: false,
			next: ["gbench"],
			exit: EXIT.failed,
		};
	if (error instanceof InstanceTooNew)
		return refusalAnswer("instance", address, error.message, ["gbench --stop"]);
	if (error instanceof RecordsNotCopied)
		return refusalAnswer("instance", address, error.message, ["gbench"]);
	if (error instanceof DOMException && error.name === "TimeoutError")
		return {
			kind: "still-running",
			address,
			text: "the bench held the verb past its bound without an answer; what it started may still be running",
			data: { stillRunning: true },
			truncated: false,
			next: ["gbench show '@interrupted'", "gbench doctor"],
			exit: EXIT.stillRunning,
		};
	if (goesOn(typed[0]) && isCutOff(error))
		return {
			kind: "still-running",
			address,
			text: "the bench ended in the middle of it; what came in is kept, and the same line goes on",
			data: { stillRunning: true },
			truncated: false,
			next: [gbenchLine(...typed)],
			exit: EXIT.stillRunning,
		};
	return {
		kind: "failed",
		address,
		text: error instanceof Error ? error.message : String(error),
		data: { failed: String(error) },
		truncated: false,
		next: ["gbench --stop", "gbench"],
		exit: EXIT.failed,
	};
}

const typed = process.argv.slice(2);
if (typed[0] === SERVE_VERB) {
	const project = resolve(typed[1] ?? process.cwd());
	serveInstance(project, typed[2] ?? project);
} else if (typed[0] === HUB_SERVE_VERB) {
	serveHub(Number(typed[1]));
} else if (typed[0] === LOGGED_VERB) {
	runLoggedCommand(typed[1] ?? "", typed[2] ?? "");
} else if (typed[0] === SCRIPT_HOST_VERB) {
	await serveScripts(resolve(typed[1] ?? ""), Number(typed[2]));
} else if (typed[0] === LAUNCH_VERB) {
	process.stdout.write(String(launchSelf(typed.slice(1))));
} else if (tookEnvFile(process.cwd())) {
	process.stderr.write(
		`refused: bun read this folder's .env into gbench, and the servers it starts would inherit it; run it as: bun ${NO_ENV_FILE} ${Bun.main} ${typed.join(" ")}\n`,
	);
	process.exitCode = EXIT.refused;
} else {
	// node-replay T14: the project never depends on which of its folders the command runs in; said when not this one
	const project = Project.opened(process.cwd(), Instance.wasStartedIn);
	if (project.folder !== resolve(process.cwd()))
		process.stderr.write(`project ${project.folder} (${project.why})\n`);
	const answer = await answerOf(typed, project.folder).catch((error) =>
		failedAnswer(error, project.folder),
	);
	// the hub's start, begun beside the verb, is done before the process ends (it never fails the verb)
	const hub = await hubOnce.catch(() => null);
	printAnswer(withPage(answer, hub, project.folder), typed);
}
