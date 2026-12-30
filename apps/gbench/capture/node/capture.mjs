// graph-bench capture hook for Node, loaded with NODE_OPTIONS=--import "file:///<path>/capture.mjs".
// It records each model call this process makes inside a LangGraph run (request and response bytes, tags from the run
// context) as JSON lines in <GBENCH_CAPTURE_DIR>/<pid>.<UTC day>.jsonl, a file per day; the lines are described in
// FORMAT.md next to this file's folder. NODE_OPTIONS reaches every Node process of the shell, so a call outside any graph run is let through untouched
// and the file is made at the first graph call: a process that never makes one (a dev server, a watcher) writes nothing.
// It makes no network call, keeps every header outside an allowlist as "[redacted]", does nothing when CI is set, and on
// any error of its own lets the call through untouched (capture-hook#D1-D5, D25).
// It also records each invocation of a served graph, the store calls its nodes make, the store's content at first touch
// and the reads that leave the process, and gives a replay (metadata.gbench_replay) a private store seeded from
// GBENCH_STORE_SEEDS (store-capture §3-§5, §7).
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import diagnosticsChannel from "node:diagnostics_channel";
import {
	appendFileSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { installStoreCapture } from "./store-capture.mjs";

/** The bench's version this copy is of, from its folder `<home>/capture/<version>/node/` (capture-hook#D19); `source` in the repository. */
const HOOK_VERSION = (() => {
	const parts = fileURLToPath(import.meta.url).split(/[\\/]/);
	return parts.at(-4) === "capture" ? parts.at(-3) : "source";
})();

const CAPTURE_DIR = process.env.GBENCH_CAPTURE_DIR;
const KEPT_REQUEST_HEADER =
	/^(content-type|content-length|accept|accept-encoding|anthropic-version|anthropic-beta|user-agent|x-stainless-.*)$/i;
const KEPT_RESPONSE_HEADER =
	/^(content-type|content-length|accept|accept-encoding|anthropic-version|anthropic-beta|user-agent|x-stainless-.*|content-encoding|request-id)$/i;

let callsSeen = 0;
let callsCaptured = 0;
let firstCallAnnounced = false;
let bypassAnnounced = false;
let insideOwnDispatch = false;
// the file starts at the first kept call; status lines from before it wait here, then go first
let fileStarted = false;
const waitingStatus = [];

// T59b: one file per UTC day, so retention deletes a live server's past days whole and never rewrites the file it
// appends to. Each day's file starts with the last status of each phase so far (its load first): it reads alone.
let dayFile;
const statusSoFar = new Map();
function appendTo(file, stamped) {
	try {
		const line = `${JSON.stringify(stamped)}\n`;
		appendFileSync(file, line);
		return line.length;
	} catch {
		return 0;
	}
}
/** The days a file nobody reads stays: the bench reads and deletes them, and a server may run for months without one. */
const UNREAD_KEPT_DAYS = 90;
/** The hooks' own files not written for that long, or for as long as the folder's own retention where that is longer. */
function deleteUnread() {
	try {
		let days = UNREAD_KEPT_DAYS;
		for (const [file, read] of [
			["hook.json", (text) => JSON.parse(text).keepDays],
			["retention-days", Number],
		])
			try {
				const own = read(readFileSync(join(CAPTURE_DIR, file), "utf8"));
				if (own > days) days = own;
			} catch {}
		const before = Date.now() - days * 86_400_000;
		for (const name of readdirSync(CAPTURE_DIR)) {
			if (!/^\d+(\.\d{4}-\d\d-\d\d)?\.jsonl$/.test(name)) continue;
			try {
				const file = join(CAPTURE_DIR, name);
				if (statSync(file).mtimeMs < before) rmSync(file);
			} catch {}
		}
	} catch {}
}
function todaysFile() {
	const file = join(
		CAPTURE_DIR,
		`${process.pid}.${new Date(Date.now()).toISOString().slice(0, 10)}.jsonl`,
	);
	if (file !== dayFile) deleteUnread();
	if (dayFile !== undefined && file !== dayFile)
		for (const stamped of statusSoFar.values()) appendTo(file, stamped);
	dayFile = file;
	return file;
}
/** A line to today's file, or to the file a call began in: a call's lines stay in one file. Its size. */
function append(line, file = todaysFile()) {
	const stamped = { t: Date.now(), pid: process.pid, ...line };
	if (line.type === "status" && line.phase !== "exit") {
		statusSoFar.delete(line.phase);
		statusSoFar.set(line.phase, stamped);
	}
	return appendTo(file, stamped);
}
function startFile() {
	if (fileStarted) return;
	fileStarted = true;
	try {
		// Windows gets no mode: the folder keeps the ACL it inherits (a mode there can leave the folder's own user locked out)
		mkdirSync(
			CAPTURE_DIR,
			process.platform === "win32"
				? { recursive: true }
				: { recursive: true, mode: 0o700 },
		);
	} catch {}
	for (const line of waitingStatus.splice(0)) append(line);
}
function writeLine(line, file) {
	startFile();
	return append(line, file);
}
function writeStatus(phase, fields = {}) {
	// a hook error says the build that wrote it: the bench tells this build's from an older one's after an upgrade
	const line = {
		type: "status",
		phase,
		...(phase === "hook_error" ? { hook: HOOK_VERSION } : {}),
		...fields,
	};
	if (fileStarted) append(line);
	else if (waitingStatus.length < 20) waitingStatus.push(line);
}

/** Host and path of a model API call: api.anthropic.com, or any host whose path ends in /v1/messages. */
function isModelCall(host, path) {
	return host === "api.anthropic.com" || path.endsWith("/v1/messages");
}

const headerPairsOf = (headers) =>
	!headers
		? []
		: Array.isArray(headers)
			? Array.from({ length: headers.length >> 1 }, (_, i) => [
					headers[2 * i],
					headers[2 * i + 1],
				])
			: typeof headers.entries === "function"
				? [...headers.entries()]
				: Object.entries(headers);

function allowlisted(pairs, allowed) {
	return Object.fromEntries(
		pairs.map(([name, value]) => [
			String(name).toLowerCase(),
			allowed.test(name) ? String(value) : "[redacted]",
		]),
	);
}

const bytesOf = (body) =>
	typeof body === "string"
		? Buffer.from(body)
		: body instanceof Uint8Array
			? Buffer.from(body.buffer, body.byteOffset, body.byteLength)
			: body instanceof ArrayBuffer
				? Buffer.from(body)
				: null;

/** One id per in-process invoke: LangGraph shares one abort signal across every task of an invoke (an internal, so a missing one leaves the tag out). */
const invokeIds = new WeakMap();
function rootRunIdOf(configurable) {
	const marker = configurable.__pregel_abort_signals?.externalAbortSignal;
	if (!marker || typeof marker !== "object") return undefined;
	if (!invokeIds.has(marker)) invokeIds.set(marker, randomUUID());
	return invokeIds.get(marker);
}

// The same rule as callLabelsOf in packages/langgraph/chat-events (this file loads before any package): LangChain's
// own names and tags left out; a run named by its model's class (ChatAnthropic, CachedChatAnthropic) carries no label.
const DEFAULT_NAME =
	/^(?=[A-Z])[A-Za-z0-9]*(Chat|Runnable|Fake|Anthropic|OpenAI|Ollama|Bedrock|Gemini|VertexAI|Mistral|Groq|Cohere)[A-Za-z0-9]*$/;
const INTERNAL_TAG = /^(seq:|langsmith:|graph:step:|langgraph:|map:key:|__)/;

/**
 * A model call's labels: the run names, metadata labels and tags between it and its node (`withConfig({ runName })`,
 * `metadata.label`, tags). The chat model's own tags and metadata reach only LangChain's callbacks, which this file,
 * loaded before any package, cannot join (FIX10 NEW-13): the stream's start event carries them.
 */
function callLabelsOf(store, config, node) {
	const labels = [];
	const name = (value) => {
		if (
			typeof value === "string" &&
			value.trim() &&
			!DEFAULT_NAME.test(value.trim())
		)
			labels.push(value.trim());
	};
	const tags = (list) => {
		if (Array.isArray(list))
			for (const tag of list)
				if (typeof tag === "string" && tag.trim() && !INTERNAL_TAG.test(tag))
					labels.push(tag.trim());
	};
	const label = (metadata) => {
		if (typeof metadata?.label === "string" && metadata.label.trim())
			labels.push(metadata.label.trim());
	};
	let run = store;
	for (let depth = 0; run && depth < 6 && run.name !== node; depth += 1) {
		name(run.name);
		label(run.metadata ?? run.extra?.metadata);
		tags(run.tags);
		run = run.parent_run;
	}
	name(config.runName);
	label(config.metadata);
	tags(config.tags);
	return labels.length ? [...new Set(labels)].slice(0, 8) : undefined;
}

/** LangGraph JS keeps the running node's RunnableConfig in langchain-core's one AsyncLocalStorage. */
const runContext = () =>
	globalThis[Symbol.for("ls:tracing_async_local_storage")]?.getStore();
const nodeConfig = () => runContext()?.extra?.[Symbol.for("lc:child_config")];

function langGraphTags() {
	try {
		const store = runContext();
		const config = store?.extra?.[Symbol.for("lc:child_config")];
		if (!config) return {};
		const configurable = config.configurable ?? {};
		const metadata = config.metadata ?? {};
		return {
			thread_id: configurable.thread_id ?? metadata.thread_id,
			run_id: metadata.run_id ?? configurable.run_id,
			assistant_id: metadata.assistant_id ?? configurable.assistant_id,
			node: metadata.langgraph_node,
			checkpoint_ns:
				configurable.checkpoint_ns ?? metadata.langgraph_checkpoint_ns,
			task_id: configurable.__pregel_task_id,
			step: metadata.langgraph_step,
			// store-capture: an entry's root, so an in-app invocation is one run with its invoke line's
			root_run_id: configurable.__gbench_root ?? rootRunIdOf(configurable),
			entry: configurable.__gbench_entry,
			graph_id: metadata.graph_id,
			// a graph invoked inside another's node has its own graph_id; serverInfo keeps the outermost invoke's
			root_graph_id: config.serverInfo?.graphId || undefined,
			labels: callLabelsOf(store, config, metadata.langgraph_node),
		};
	} catch {
		return {};
	}
}

/** The store capture once installed: which entries are a replay's, the entry a read is made in, a store call running. */
let storeCapture = {
	inReplay: () => false,
	callInEntry: () => undefined,
	isInsideStoreCall: () => false,
};

/** Every model call of the person's app is kept, the bench up or not; of a version's server, a replay's alone. */
function keptCall(tags) {
	return (
		process.env.GBENCH_STORE_SEEDS === undefined ||
		storeCapture.inReplay(tags.entry)
	);
}

/** A call inside a LangGraph run: its config names the node or the task (a call outside any run carries none). */
const insideGraphRun = (tags) =>
	Boolean(tags.node || tags.task_id || tags.thread_id || tags.run_id);

/** One model call's lines: start, request_body, response, chunk..., done. Each is written as soon as it is known. */
class CallRecord {
	constructor(layer, method, origin, path, headerPairs, tags) {
		this.id = `${process.pid}-${++callsSeen}`;
		this.file = todaysFile();
		this.bodyParts = undefined;
		this.finished = false;
		const requestHeaders = allowlisted(headerPairs, KEPT_REQUEST_HEADER);
		if (!firstCallAnnounced) {
			firstCallAnnounced = true;
			writeStatus("first_call", { layer });
		}
		this.write({
			type: "start",
			id: this.id,
			layer,
			method,
			host: origin,
			path,
			request_headers: requestHeaders,
			retry: Number(requestHeaders["x-stainless-retry-count"]) || 0,
			...tags,
		});
	}
	/** A line of this call, to the file it began in. */
	write(line) {
		writeLine(line, this.file);
	}
	requestBody(bytes) {
		this.bodyParts = undefined;
		this.write({
			type: "request_body",
			id: this.id,
			b64: bytes.toString("base64"),
		});
	}
	response(status, headerPairs) {
		this.write({
			type: "response",
			id: this.id,
			status,
			response_headers: allowlisted(headerPairs, KEPT_RESPONSE_HEADER),
		});
	}
	chunk(bytes) {
		this.write({
			type: "chunk",
			id: this.id,
			b64: Buffer.from(bytes).toString("base64"),
		});
	}
	done(error) {
		if (this.finished) return;
		this.finished = true;
		if (this.bodyParts) this.requestBody(Buffer.concat(this.bodyParts));
		callsCaptured++;
		this.write({
			type: "done",
			id: this.id,
			...(error
				? { error: String(error?.message ?? error).slice(0, 500) }
				: {}),
		});
	}
}

// Layer 1: the undici global dispatcher sees the wire bytes of global fetch and of any fetch on the default dispatcher.
// The handler is wrapped by a Proxy that speaks both of undici's handler APIs; the original handler always runs first-class.
const fetchSeenByDispatcher = new AsyncLocalStorage();

function wrapHandler(handler, record) {
	const first = (status, headers) =>
		record.response(
			status,
			headerPairsOf(headers).filter(
				([name]) => String(name).toLowerCase() !== "set-cookie",
			),
		);
	const tap = {
		onHeaders: (args) => first(args[0], args[1]),
		onResponseStart: (args) => first(args[1], args[2]),
		onData: (args) => record.chunk(args[0]),
		onResponseData: (args) => record.chunk(args[1]),
		onComplete: () => record.done(),
		onResponseEnd: () => record.done(),
		onError: (args) => record.done(args[0]),
		onResponseError: (args) => record.done(args[1]),
	};
	return new Proxy(handler, {
		get(target, key) {
			const value = Reflect.get(target, key, target);
			if (typeof value !== "function") return value;
			return (...args) => {
				try {
					tap[key]?.(args);
				} catch {}
				return value.apply(target, args);
			};
		},
	});
}

function patchDispatch(dispatcher) {
	const originalDispatch = dispatcher.dispatch.bind(dispatcher);
	dispatcher.dispatch = (options, handler) => {
		try {
			const path = String(options.path).split("?")[0];
			const host = String(
				options.origin ? new URL(String(options.origin)).host : "",
			);
			if (!isModelCall(host.split(":")[0], path))
				return originalDispatch(options, handler);
			const tags = langGraphTags();
			if (!insideGraphRun(tags) || !keptCall(tags)) {
				// a model call let through unkept: on this dispatcher, so no bypass
				insideOwnDispatch = true;
				try {
					return originalDispatch(options, handler);
				} finally {
					insideOwnDispatch = false;
				}
			}
			const store = fetchSeenByDispatcher.getStore();
			if (store) store.seen = true;
			const record = new CallRecord(
				"dispatcher",
				options.method,
				host,
				path,
				headerPairsOf(options.headers),
				tags,
			);
			const sentBytes = bytesOf(options.body);
			let forwarded = options;
			if (sentBytes) record.requestBody(sentBytes);
			else if (
				options.body &&
				typeof options.body[Symbol.asyncIterator] === "function"
			) {
				// undici's fetch hands over an async iterable: tee it, the bytes go on unchanged
				const source = options.body;
				record.bodyParts = [];
				forwarded = {
					...options,
					body: (async function* () {
						for await (const piece of source) {
							try {
								record.bodyParts?.push(Buffer.from(piece));
							} catch {}
							yield piece;
						}
						try {
							if (record.bodyParts)
								record.requestBody(Buffer.concat(record.bodyParts));
						} catch {}
					})(),
				};
			}
			insideOwnDispatch = true;
			try {
				return originalDispatch(forwarded, wrapHandler(handler, record));
			} finally {
				insideOwnDispatch = false;
			}
		} catch (error) {
			writeStatus("hook_error", {
				where: "model call, dispatch",
				error: String(error),
			});
			return originalDispatch(options, handler);
		}
	};
}

// Layer 2: globalThis.fetch, for fetches that never reach the dispatcher (mocks, shims); records only what layer 1 did not see.
function wrapFetch(originalFetch) {
	return function fetch(input, init) {
		const store = { seen: false };
		const tags = langGraphTags(); // read in the caller's context, before the call goes on
		const pending = fetchSeenByDispatcher.run(store, () =>
			originalFetch.call(this, input, init),
		);
		return pending.then(async (response) => {
			try {
				const url = new URL(String(input?.url ?? input), "http://unknown");
				if (
					store.seen ||
					!isModelCall(url.hostname, url.pathname) ||
					!insideGraphRun(tags) ||
					!keptCall(tags)
				)
					return response;
				const record = new CallRecord(
					"fetch",
					init?.method ?? input?.method ?? "GET",
					url.host,
					url.pathname,
					headerPairsOf(init?.headers ?? input?.headers),
					tags,
				);
				const sentBytes =
					bytesOf(init?.body) ??
					(input instanceof Request
						? Buffer.from(await input.clone().arrayBuffer())
						: null);
				if (sentBytes) record.requestBody(sentBytes);
				record.response(response.status, [...response.headers]);
				const copy = response.clone();
				(async () => {
					try {
						for await (const piece of copy.body ?? []) record.chunk(piece);
						record.done();
					} catch (error) {
						record.done(error);
					}
				})();
			} catch (error) {
				writeStatus("hook_error", {
					where: "model call, fetch",
					error: String(error),
				});
			}
			return response;
		});
	};
}

function install() {
	void globalThis.Headers; // touching this lazy global makes Node load its bundled undici, which creates the default dispatcher
	// undici 8 (Node 26) keeps fetch's dispatcher under .2, .1 holding a wrapper for the older handler API that fetch never calls
	const dispatcher =
		globalThis[Symbol.for("undici.globalDispatcher.2")] ??
		globalThis[Symbol.for("undici.globalDispatcher.1")];
	let dispatcherPatched = false;
	if (dispatcher && typeof dispatcher.dispatch === "function") {
		patchDispatch(dispatcher);
		dispatcherPatched = true;
	}
	if (typeof globalThis.fetch === "function")
		globalThis.fetch = wrapFetch(globalThis.fetch);
	// bypass: a model call that no layer above sees
	const announceBypass = (reason, fields) => {
		if (bypassAnnounced || !insideGraphRun(langGraphTags())) return;
		bypassAnnounced = true;
		writeLine({ type: "status", phase: "bypass", reason, ...fields }); // a graph's call: the file starts for it
	};
	diagnosticsChannel.subscribe("http.client.request.start", ({ request }) => {
		try {
			if (isModelCall(String(request.host), String(request.path).split("?")[0]))
				announceBypass("model call through node:http, not captured", {
					host: request.host,
					path: String(request.path).split("?")[0],
				});
		} catch {}
	});
	diagnosticsChannel.subscribe("undici:request:create", ({ request }) => {
		try {
			const path = String(request.path).split("?")[0];
			if (
				!insideOwnDispatch &&
				isModelCall(new URL(String(request.origin)).hostname, path)
			)
				announceBypass(
					"model call on an undici dispatcher other than the global one, not captured",
					{ path },
				);
		} catch {}
	});
	storeCapture = installStoreCapture({
		captureDir: CAPTURE_DIR,
		writeLine,
		writeStatus,
		nodeConfig,
		isModelCall,
	});
	watchOutsideReads();
	process.on("exit", () => {
		if (fileStarted) writeStatus("exit", { calls: callsCaptured });
	});
	writeStatus("load", {
		hook: HOOK_VERSION,
		runtime: `node ${process.version}`,
		cwd: process.cwd(),
		dispatcher: dispatcherPatched,
	});
}

/**
 * A server of an app `gbench record` runs ends with it, however the record ended (T53: a tree kill left one holding its
 * port). The record listens on a pipe named by its pid before it starts the app (app-launch.ts, recordLifelinePath); a
 * process that starts serving on a port holds a connection to it and exits when it closes. No such pipe, its pid reused
 * included, is a record gone. Nothing when no record runs this process.
 */
function endsWithItsRecord() {
	const record = process.env.GBENCH_RECORD_PID;
	if (!record) return;
	const listens = diagnosticsChannel.tracingChannel("net.server.listen");
	const onListened = ({ server }) => {
		// a pipe (tsx's own) is no port
		if (typeof server?.address?.() !== "object") return;
		listens.unsubscribe(handlers);
		const lifeline = connect(
			process.platform === "win32"
				? `\\\\.\\pipe\\gbench-record-${record}`
				: join(tmpdir(), `gbench-record-${record}.sock`),
		);
		lifeline.unref();
		lifeline.on("error", () => {});
		lifeline.on("close", () => {
			console.error(
				`gbench record (pid ${record}) ended: this server stops with it`,
			);
			process.exit(0);
		});
	};
	const handlers = { asyncEnd: onListened };
	listens.subscribe(handlers);
}

if (CAPTURE_DIR) {
	// this hook's folder is in use while this process lives: the bench never prunes it (T19). Only a hook folder the
	// bench wrote (`<home>/capture/<build>/`) is marked: one loaded from the source tree leaves it as it is (T42)
	try {
		const hookFolder = new URL("../", import.meta.url);
		if (/\/capture\/[^/]+\/$/.test(hookFolder.pathname)) {
			const loaded = new URL("loaded/", hookFolder);
			mkdirSync(loaded, { recursive: true });
			// the pid of the `gbench record` running this app, if one does, and when this process started: doctor names
			// an app that outlived it (T43), never a later process given this pid (T55); then the capture folder it writes
			// to, whose project's bench finds the server this process serves, on any port (T84); on a line of its own, where
			// it runs: in which checkout, before its first call is kept
			const record = process.env.GBENCH_RECORD_PID;
			writeFileSync(
				new URL(String(process.pid), loaded),
				record
					? `${record} ${Math.round(Date.now() - process.uptime() * 1000)} ${CAPTURE_DIR}\n${process.cwd()}`
					: "",
			);
		}
	} catch {}
	try {
		endsWithItsRecord();
	} catch {}
	try {
		if (process.env.CI)
			writeStatus("load", {
				hook: HOOK_VERSION,
				inactive: "CI",
				cwd: process.cwd(),
			});
		else install();
	} catch (error) {
		writeStatus("load", {
			hook: HOOK_VERSION,
			inactive: `hook error: ${error}`,
			cwd: process.cwd(),
		});
	}
}

// Outside reads (store-capture §7): an HTTP request that is no model call, or a connection a node opens outside a model
// call and outside a store call, said of the kept entry it is made in.
let undiciConnecting = false;
let socketJustOpened;
function outsideRead(kind, host, path) {
	if (storeCapture.isInsideStoreCall()) return;
	const call = storeCapture.callInEntry();
	if (call) outsideReadLine(call, kind, host, path);
}

const outsideReadLine = (call, kind, host, path) =>
	writeLine({
		type: "outside_read",
		entry: call.entry,
		node: call.node,
		step: call.step,
		kind,
		host,
		...(path ? { path } : {}),
	});

/** An HTTP request: an outside read unless it is a model call; its path without the query. */
function httpRequest(hostname, host, rawPath) {
	const path = String(rawPath).split("?")[0];
	if (!isModelCall(hostname, path)) outsideRead("http", host, path);
}

/** Watches this process's connections and requests for the reads that leave it, said of the kept entry they are made in. */
function watchOutsideReads() {
	diagnosticsChannel.subscribe("undici:client:beforeConnect", () => {
		undiciConnecting = true;
	});
	diagnosticsChannel.subscribe("net.client.socket", ({ socket }) => {
		try {
			if (undiciConnecting) {
				undiciConnecting = false;
				return;
			}
			const call = storeCapture.callInEntry();
			if (!call || storeCapture.isInsideStoreCall()) return;
			const opened = { http: false };
			socketJustOpened = opened;
			queueMicrotask(() => {
				if (socketJustOpened === opened) socketJustOpened = undefined;
			});
			socket.once("connectionAttempt", (ip, port) => {
				if (!opened.http)
					try {
						outsideReadLine(call, "tcp", `${ip}:${port}`);
					} catch {}
			});
		} catch {}
	});
	diagnosticsChannel.subscribe("http.client.request.start", ({ request }) => {
		try {
			if (socketJustOpened) socketJustOpened.http = true;
			httpRequest(String(request.host), String(request.host), request.path);
		} catch {}
	});
	diagnosticsChannel.subscribe("undici:request:create", ({ request }) => {
		try {
			const url = new URL(String(request.origin));
			httpRequest(url.hostname, url.host, request.path);
		} catch {}
	});
}
