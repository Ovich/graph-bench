// What the Node hook's store capture keeps of a value (store-capture.mjs imports it): its data as JSON keeps it, the
// server's request words and the secrets out (T94 #3, T94b, T113), an output capped (T134).

/** The ids a namespace carries no value of: dropped from a recorded `configurable` without a word. */
const RUN_IDS = new Set(
	"thread_id checkpoint_id checkpoint_ns checkpoint_map run_id assistant_id graph_id".split(
		" ",
	),
);
/** What the server puts in `configurable` and a capture file must never keep (T94 #3), as headers are redacted: its
 * auth objects (`langgraph_auth_user`, …) and the request headers it forwards (`x-*`, `authorization`, cookies). */
const SERVER_SECRETS = /^(langgraph_|x-|authorization$|cookie$|set-cookie$)/i;
/** A configurable key never kept, at any depth (T94b): an id's key (`…_id`, `…Id`) never (T94c), but a key's own (T113). */
const SECRET_KEY = /token|secret|passw|cookie|api.?key|credential|bearer/i;
/** A key naming a key, kept out even as an id (`private_key`, `aws_access_key_id`; T113). */
const KEY_OF_A_KEY = /(private|signing|access|secret|api).?key/i;
/** `auth` as one of a key's words (`auth`, `userAuth`, `authentication`), never inside another (`author`, T94c). */
const AUTH_WORDS = new Set(["auth", "authorization", "authentication"]);
const wordsOf = (key) =>
	key
		.replace(/([a-z\d])([A-Z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z\d]+/);
const isSecretKey = (key) =>
	KEY_OF_A_KEY.test(key) ||
	(!/(_id|Id)$/.test(key) &&
		(SECRET_KEY.test(key) ||
			wordsOf(key).some((word) => AUTH_WORDS.has(word))));
/** A string kept as "<redacted>", at any depth (T94b, T113): a JWT, a bearer or basic credential, a PEM private key, a
 * known service's token. */
const KEY_SHAPES = [
	/^eyJ[\w-]+(\.[\w-]*){2}$/,
	/^bearer \S+$/i,
	/-----BEGIN [A-Z ]*PRIVATE KEY-----/,
	/^(sk[-_][\w-]{16,}|(ghp_|github_pat_|xox[a-z]-)[\w-]+|AKIA[\dA-Z]{16})$/,
];
/** Its credential decoded is `user:password`: "Basic German" is none. */
const isBasic = (value) =>
	/^basic \S+$/i.test(value) &&
	Buffer.from(value.slice(6), "base64").includes(":");
const isKey = (value) =>
	KEY_SHAPES.some((shape) => shape.test(value)) || isBasic(value);
/** A long opaque string (base64 or base64url, letters and digits), a key's in a configurable alone: a graph's own ids,
 * without which its run can't be replayed, look the same. */
const OPAQUE = /^(?=.*\d)(?=.*[a-z])[\w+/=-]{32,}$/i;
/** An id, never redacted (T113): a UUID, words joined (`my_long_name_2`), or a hash: hex of exactly 40 or 64 characters
 * (a git sha, a sha256), never under a key whose name says "key" (T117: many API keys are 32 hex). */
const isId = (value, isUnderKey) =>
	/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value) ||
	(!isUnderKey && /^([\da-f]{40}|[\da-f]{64})$/i.test(value)) ||
	/^[a-z][a-z\d]*([_-][a-z\d]+)+$/.test(value);
/** Whether a string at `path` is opaque; the name of the key it is under, its list indices aside, can say "key". */
const isOpaque = (value, path) =>
	OPAQUE.test(value) &&
	!isId(value, /key/i.test(/[^.]*$/.exec(path.replace(/(\[\d+\])+$/, ""))[0]));

/** What a dropped value was (T137): a function a replay can't call is a likely blocker, said as one. */
const droppedKindOf = (value) =>
	typeof value === "function"
		? "function"
		: typeof value === "symbol"
			? "symbol"
			: typeof value === "object"
				? "class instance"
				: "other";

/** A value as data: what JSON keeps; a function or a class instance without toJSON is dropped, its path told, and its
 * kind in `kinds` when given (T137). */
export function dataOf(value, path, dropped, around = [], kinds) {
	const drop = (kind) => {
		dropped.push(path);
		if (kinds) kinds[path] = kind;
		return undefined;
	};
	if (value === null || ["string", "number", "boolean"].includes(typeof value))
		return value;
	if (value === undefined) return undefined;
	if (typeof value !== "object") return drop(droppedKindOf(value));
	if (around.includes(value)) return drop("other");
	const inside = [...around, value];
	if (Array.isArray(value))
		return value.map((each, i) =>
			dataOf(each, `${path}[${i}]`, dropped, inside, kinds),
		);
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) {
		if (typeof value.toJSON === "function") return value;
		return drop("class instance");
	}
	return Object.fromEntries(
		Object.entries(value).map(([key, each]) => [
			key,
			dataOf(each, `${path}.${key}`, dropped, inside, kinds),
		]),
	);
}

/** Data with its secrets out (T94b), the path of each told to `leftOut` (T113). A run's own values keep the place of
 * each as "<redacted>", so that a case knows it is not whole; a configurable, sent without them, loses a key like
 * `apiKey` with all it holds. */
function withoutSecrets(data, root, leftOut, isConfigurable) {
	const out = (value, path, isNamed) => {
		if (typeof value === "string") {
			const isSecret =
				(isNamed && value) ||
				isKey(value) ||
				(isConfigurable && isOpaque(value, path));
			if (!isSecret) return value;
			leftOut.push(path);
			return "<redacted>";
		}
		if (typeof value?.toJSON === "function")
			return out(value.toJSON(), path, isNamed);
		if (Array.isArray(value))
			return value.map((each, i) => out(each, `${path}[${i}]`, isNamed));
		if (Object.getPrototypeOf(value ?? 0) !== Object.prototype) return value;
		return Object.fromEntries(
			Object.entries(value).flatMap(([key, each]) => {
				const at = `${path}.${key}`;
				const isSecret = isSecretKey(key);
				if (!isSecret || !isConfigurable)
					return [[key, out(each, at, isNamed || isSecret)]];
				leftOut.push(at);
				return [];
			}),
		);
	};
	return out(data, root, false);
}

/** A recorded configurable: run ids, internals (`__pregel_*`, `__gbench_*`) and what the server forwards of the request
 * (auth, headers) removed, the rest as data. */
export function configurableOf(configurable, dropped, leftOut = [], kinds) {
	const kept = Object.entries(configurable ?? {}).filter(
		([key]) =>
			!RUN_IDS.has(key) && !key.startsWith("__") && !SERVER_SECRETS.test(key),
	);
	return withoutSecrets(
		dataOf(Object.fromEntries(kept), "configurable", dropped, undefined, kinds),
		"configurable",
		leftOut,
		true,
	);
}

/** What a run was given, holds or gave back, as the hook keeps it: as data, its secrets out. */
export function valuesOf(values, path = "", dropped = [], kinds, leftOut = []) {
	const data = dataOf(values, path, dropped, undefined, kinds);
	return withoutSecrets(data, path, leftOut);
}

/** How large an output is kept, its JSON after redaction: past it, its size alone is said (T134). */
const OUTPUT_CAP_BYTES = 1_000_000;

/** An invocation's output as the hook keeps it (T134): capped. */
export function outputKeptOf(values) {
	const dropped = [];
	const secretShaped = [];
	const output = valuesOf(values, "output", dropped, undefined, secretShaped);
	const bytes = Buffer.byteLength(JSON.stringify(output));
	return {
		...(bytes > OUTPUT_CAP_BYTES ? { outputCut: bytes } : { output }),
		...(dropped.length ? { dropped } : {}),
		...(secretShaped.length ? { secretShaped } : {}),
	};
}
