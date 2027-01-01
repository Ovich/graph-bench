// A command and a bench from the two sides of the page's own thread (page-apart#D11): a CLI of 0.4.24, which knows the
// page's address alone, asks this bench there; this CLI asks a bench of 0.4.24 at its one port.
import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VERB_LINES, type VerbRequest } from "@graph-bench/contracts";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { freeLoopbackPort } from "../lib/free-port";
import { answerOf } from "../lib/verb-answers";
import { GBENCH_VERSION } from "../lib/version";
import { Records } from "../records";
import { Instance } from ".";
import { freePortFrom, hashedPort } from "./folder-port";
import {
	benchHomeFolder,
	canonicalFolder,
	readInstanceRecord,
	writeInstanceRecord,
} from "./instance-record";
import { serveBench } from "./served-bench.fixture";
import { verbRoutes } from "./verb-routes";

useScratchBenchHome();
const ends: (() => unknown)[] = [];
afterEach(async () => {
	for (const end of ends.splice(0).reverse()) await end();
});

const SECRET = "s";

function projectFolder(): string {
	const made = join(mkdtempSync(join(tmpdir(), "gbench-release-")), "project");
	mkdirSync(made);
	return canonicalFolder(made);
}

/** This bench, and 0.4.24's own three requests, each sent to the port its record names. */
async function askedByTheOlderCli() {
	const folder = projectFolder();
	const records = Records.open(folder, { clock: () => new Date() });
	ends.push(() => records.close());
	const stopsAsked: string[] = [];
	const port = freeLoopbackPort();
	const bench = await serveBench({
		folder,
		pagePort: port,
		secret: SECRET,
		verbContext: {
			folder,
			clock: () => new Date(),
			authHeader: undefined,
			records,
		},
		onStopAsked: () => stopsAsked.push("asked"),
	});
	ends.push(bench.stop);
	const authorization = `Bearer ${SECRET}`;
	const post = (path: string, body: object, accept = "*/*") =>
		fetch(`http://127.0.0.1:${port}/_instance/${path}`, {
			method: "POST",
			headers: { authorization, "content-type": "application/json", accept },
			body: JSON.stringify(body),
		});
	return {
		folder,
		stopsAsked,
		ping: (secret = SECRET) =>
			fetch(`http://127.0.0.1:${port}/_instance/ping`, {
				headers: { authorization: `Bearer ${secret}` },
			}),
		verb: (request: VerbRequest) =>
			post(`verb/${request.verb}`, request, VERB_LINES),
		stop: () => post("stop", { checkout: folder }),
	};
}

test("a CLI of 0.4.24 on this bench, by the page's address: its ping, a verb held with each line as it is said, its stop", async () => {
	const older = await askedByTheOlderCli();
	const { folder } = older;
	expect(await (await older.ping()).json()).toMatchObject({
		folder,
		version: GBENCH_VERSION,
	});
	expect((await older.ping("another")).status).toBe(401);

	const release = Promise.withResolvers<void>();
	const waiting = spyOn(verbRoutes, "wait").mockImplementation(
		async (context) => {
			context.say?.("sent: 1 of 2");
			await release.promise;
			return answerOf(context, "wait", "both are in", [], 0, null);
		},
	);
	ends.push(() => waiting.mockRestore());
	const held = await older.verb({ verb: "wait", args: [], flags: {}, folder });
	const lines = held.body?.getReader();
	const next = async () =>
		new TextDecoder().decode((await lines?.read())?.value).trim();
	// said while the verb is still held
	expect(JSON.parse(await next())).toEqual({ say: "sent: 1 of 2" });
	release.resolve();
	expect(JSON.parse(await next())).toMatchObject({
		answer: { text: "both are in", exit: 0 },
	});

	expect(await (await older.stop()).json()).toEqual({ stopping: true });
	await Bun.sleep(200);
	expect(older.stopsAsked).toEqual(["asked"]);
}, 30_000);

/** A bench of 0.4.24 that says it is `version`, its record as that build writes it: no port of the commands' own. */
async function olderBench(version: string) {
	const folder = projectFolder();
	const port = freePortFrom(hashedPort(folder, benchHomeFolder()));
	const bench = Bun.spawn(
		[
			"bun",
			join(import.meta.dir, "bench-of-0-4-24.fixture.ts"),
			`${port}`,
			folder,
			version,
		],
		{ stdout: "pipe", stderr: "inherit", windowsHide: true },
	);
	ends.push(() => bench.kill());
	const output = bench.stdout.getReader();
	// up: its first line
	await output.read();
	writeInstanceRecord({
		folder,
		port,
		secret: SECRET,
		pid: bench.pid,
		startedAt: new Date().toISOString(),
	});
	return {
		folder,
		port,
		ended: bench.exited,
		/** What it was asked, once it has ended. */
		asked: async () => {
			let said = "";
			for (;;) {
				const { value, done } = await output.read();
				if (done) return said.trim().split("\n");
				said += new TextDecoder().decode(value);
			}
		},
	};
}
const budget = (folder: string): VerbRequest => ({
	verb: "budget",
	args: [],
	flags: {},
	folder,
});

test("this CLI on a bench of 0.4.24 of its own version: joined, every command asked at its one port, its stop too", async () => {
	const older = await olderBench(GBENCH_VERSION);
	const { folder } = older;
	const answer = await Instance.call(folder, "budget", budget(folder));
	expect(answer.text).toBe("answered by 0.4.24");
	expect(await Instance.read(folder)).toMatchObject({ state: "running" });
	expect(await Instance.stop(folder)).toMatchObject({ kind: "stopped" });
	expect(await older.ended).toBe(0);
	const asked = await older.asked();
	expect(new Set(asked)).toEqual(
		new Set([
			"GET /_instance/ping",
			"POST /_instance/verb/budget",
			"POST /_instance/stop",
		]),
	);
}, 30_000);

test("this CLI on a bench of an older version: stopped at its one port, and this one's started on the same address", async () => {
	const older = await olderBench("0.4.1");
	const { folder, port } = older;
	ends.push(() => Instance.stop(folder));
	const answer = await Instance.call(folder, "budget", budget(folder));
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain(
		`restarted this folder's instance (was 0.4.1); the page: http://localhost:${port}/`,
	);
	expect(await older.ended).toBe(0);
	expect(await older.asked()).toContain("POST /_instance/stop");
	const record = readInstanceRecord(folder);
	expect(record?.port).toBe(port);
	expect(record?.commandsPort).toBeNumber();
}, 60_000);
