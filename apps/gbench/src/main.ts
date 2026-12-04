// gbench's entry (grounding §3): reads the verb and hands it to its feature.
import { basename, resolve } from "node:path";
import { doctor, doctorText, MalformedServerAddress } from "./doctor";
import { Instance, SERVE_VERB, serveInstance } from "./instance";
import { EXIT, type Outcome, printOutcome } from "./lib/cli-output";
import { closestName, usageText, verbTable } from "./lib/verb-table";

const knownFlags = ["--json", "--help", "--stop", "--url"];

function refusal(
	kind: string,
	address: string,
	text: string,
	next: string[],
): Outcome {
	return {
		kind,
		address,
		text,
		data: { refused: text },
		next,
		exitCode: EXIT.refused,
	};
}

function unknownFlag(args: string[]): string | undefined {
	return args.find((arg) => arg.startsWith("--") && !knownFlags.includes(arg));
}

async function startOrJoinOutcome(
	folder: string,
	address: string,
): Promise<Outcome> {
	const instance = await Instance.startOrJoin(folder);
	return {
		kind: "instance",
		address,
		text: `page ${instance.link}${instance.started ? "" : " (joined)"}\ninstance port ${instance.port}`,
		data: {
			port: instance.port,
			link: instance.link,
			started: instance.started,
		},
		next: ["gbench doctor"],
		exitCode: EXIT.done,
	};
}

async function stopOutcome(folder: string, address: string): Promise<Outcome> {
	const running = (await Instance.read(folder))?.running === true;
	if (running) await Instance.stop(folder);
	return {
		kind: "instance",
		address,
		text: running ? "stopped" : "no instance running",
		data: { stopped: running },
		next: ["gbench"],
		exitCode: EXIT.done,
	};
}

async function doctorOutcome(
	folder: string,
	address: string,
	args: string[],
): Promise<Outcome> {
	const urlAt = args.indexOf("--url");
	const url = urlAt >= 0 ? args[urlAt + 1] : undefined;
	if (urlAt >= 0 && (url === undefined || url.startsWith("--")))
		return refusal("doctor", address, "--url needs a URL or a port", [
			"gbench doctor --url http://localhost:2024",
		]);
	const report = await doctor(folder, { url }).catch((error: unknown) => {
		if (error instanceof MalformedServerAddress) return error;
		throw error;
	});
	if (report instanceof MalformedServerAddress)
		return refusal("doctor", address, report.message, [
			"gbench doctor --url http://localhost:2024",
		]);
	return {
		kind: "doctor",
		address,
		text: doctorText(report),
		data: { servers: report.servers, instance: report.instance },
		next: report.next,
		exitCode: report.noServerAnswered ? EXIT.serverUnreachable : EXIT.done,
	};
}

async function outcomeOf(args: string[], folder: string): Promise<Outcome> {
	const address = `gbench://${basename(folder)}`;
	const verb = args[0] && !args[0].startsWith("--") ? args[0] : "";
	const rest = verb ? args.slice(1) : args;
	const entry = verbTable.find((known) => known.verb === verb);
	if (!entry) {
		const guess = closestName(
			verb,
			verbTable.map((known) => known.verb).filter(Boolean),
		);
		return refusal(
			"refused",
			address,
			`unknown verb ${verb}${guess ? `: did you mean ${guess}?` : ""}`,
			[guess ? `gbench ${guess} --help` : "gbench --help"],
		);
	}
	const helpText = !verb
		? usageText()
		: entry.sprint === undefined
			? entry.usage
			: `${entry.usage}
not yet: sprint ${entry.sprint}`;
	if (rest.includes("--help"))
		return {
			kind: "help",
			address,
			text: helpText,
			data: { usage: helpText },
			next: verb
				? [
						`gbench ${verb === "doctor" ? "doctor --url http://localhost:2024" : "--help"}`,
					]
				: ["gbench doctor --url http://localhost:2024"],
			exitCode: EXIT.done,
		};
	if (entry.sprint !== undefined)
		return refusal(verb, address, `not yet: sprint ${entry.sprint}`, [
			"gbench doctor",
		]);
	const strayFlag = unknownFlag(rest);
	if (strayFlag) {
		const guess = closestName(strayFlag, knownFlags);
		return refusal(
			verb || "instance",
			address,
			`unknown option ${strayFlag}${guess ? `: did you mean ${guess}?` : ""}`,
			[`gbench ${verb ? `${verb} ` : ""}--help`],
		);
	}
	if (verb === "doctor") return doctorOutcome(folder, address, rest);
	return rest.includes("--stop")
		? stopOutcome(folder, address)
		: startOrJoinOutcome(folder, address);
}

const args = process.argv.slice(2);
if (args[0] === SERVE_VERB) {
	serveInstance(resolve(args[1] ?? process.cwd()));
} else {
	const outcome = await outcomeOf(args, process.cwd()).catch(
		(error: unknown): Outcome => ({
			kind: "failed",
			address: `gbench://${basename(process.cwd())}`,
			text: error instanceof Error ? error.message : String(error),
			data: { failed: String(error) },
			next: ["gbench --stop", "gbench"],
			exitCode: EXIT.failed,
		}),
	);
	printOutcome(outcome, args.includes("--json"));
}
