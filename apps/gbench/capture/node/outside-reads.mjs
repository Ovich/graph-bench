// graph-bench's outside reads, part of the Node hook's store capture (store-capture.mjs installs it, §7): an HTTP request
// that is no model call, or a connection a node opens outside a model call and outside a store call.
import diagnosticsChannel from "node:diagnostics_channel";

/** What the store capture lends: the entry a read is made in, whether a store call is running, its line writer, its io. */
let callInEntry;
let insideStoreCall;
let writeLine;
let io;
let undiciConnecting = false;
let socketJustOpened;
function outsideRead(kind, host, path) {
	if (insideStoreCall.getStore()) return;
	const call = callInEntry();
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
	if (!io.isModelCall(hostname, path)) outsideRead("http", host, path);
}

/** Watches this process's connections and requests for the reads that leave it, said of the kept entry they are made in. */
export function watchOutsideReads(lent) {
	({ callInEntry, insideStoreCall, writeLine, io } = lent);
	diagnosticsChannel.subscribe("undici:client:beforeConnect", () => {
		undiciConnecting = true;
	});
	diagnosticsChannel.subscribe("net.client.socket", ({ socket }) => {
		try {
			if (undiciConnecting) {
				undiciConnecting = false;
				return;
			}
			const call = callInEntry();
			if (!call || insideStoreCall.getStore()) return;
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
