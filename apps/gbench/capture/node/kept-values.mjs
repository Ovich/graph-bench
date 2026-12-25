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
/** A configurable string kept as "<redacted>", at any depth (T94b, T113): a JWT, a bearer or basic credential, a PEM
 * private key, a known service's token, or a long opaque key (base64 or base64url, letters and digits). */
const SECRET_VALUES = [
	/^eyJ[\w-]+(\.[\w-]*){2}$/,
	/^(bearer|basic) \S+$/i,
	/-----BEGIN [A-Z ]*PRIVATE KEY-----/,
	/^(sk[-_]|ghp_|github_pat_|xox[bp]-)[\w-]+$|^AKIA[\dA-Z]{16}$/,
];
const OPAQUE = /^(?=.*\d)(?=.*[a-z])[\w+/=-]{32,}$/i;
/** An id, never redacted (T113): a UUID, words joined (`my_long_name_2`), or a hash: hex of exactly 40 or 64 characters
 * (a git sha, a sha256), never under a key whose name says "key" (T117: many API keys are 32 hex). */
const isId = (value, isUnderKey) =>
	/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value) ||
	(!isUnderKey && /^([\da-f]{40}|[\da-f]{64})$/i.test(value)) ||
	/^[a-z][a-z\d]*([_-][a-z\d]+)+$/.test(value);
/** Whether a string at `path` is a secret; the name of the key it is under, its list indices aside, can say "key". */
const isSecretValue = (value, path) =>
	SECRET_VALUES.some((shape) => shape.test(value)) ||
	(OPAQUE.test(value) &&
		!isId(
			value,
			/key/i.test(/[^.]*$/.exec(path.replace(/(\[\d+\])+$/, ""))[0]),
		));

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
export function dataOf(value, path, dropped, seen = new WeakSet(), kinds) {
	const drop = (kind) => {
		dropped.push(path);
		if (kinds) kinds[path] = kind;
		return undefined;
	};
	if (value === null || ["string", "number", "boolean"].includes(typeof value))
		return value;
	if (value === undefined) return undefined;
	if (typeof value !== "object") return drop(droppedKindOf(value));
	if (seen.has(value)) return drop("other");
	seen.add(value);
	const data = insideOf(value, path, dropped, seen, kinds);
	// one held twice is no circle
	seen.delete(value);
	return data;
}

function insideOf(value, path, dropped, seen, kinds) {
	if (Array.isArray(value))
		return value.map((each, i) =>
			dataOf(each, `${path}[${i}]`, dropped, seen, kinds),
		);
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) {
		if (typeof value.toJSON === "function") return value;
		dropped.push(path);
		if (kinds) kinds[path] = "class instance";
		return undefined;
	}
	return Object.fromEntries(
		Object.entries(value).map(([key, each]) => [
			key,
			dataOf(each, `${path}.${key}`, dropped, seen, kinds),
		]),
	);
}

/** A configurable's data with its secrets out (T94b): keys like `apiKey` dropped, values like a JWT redacted; the path
 * of each told to `leftOut` (T113: a replay sends it without them). */
function withoutSecrets(value, path, leftOut) {
	if (typeof value === "string") {
		if (!isSecretValue(value, path)) return value;
		leftOut.push(path);
		return "<redacted>";
	}
	if (Array.isArray(value))
		return value.map((each, i) =>
			withoutSecrets(each, `${path}[${i}]`, leftOut),
		);
	if (Object.getPrototypeOf(value ?? 0) !== Object.prototype) return value;
	return Object.fromEntries(
		Object.entries(value).flatMap(([key, each]) => {
			if (!isSecretKey(key))
				return [[key, withoutSecrets(each, `${path}.${key}`, leftOut)]];
			leftOut.push(`${path}.${key}`);
			return [];
		}),
	);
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
	);
}

/** A value as the hook keeps it: as data, its secrets out as a configurable's. */
export const keptOf = (value) => withoutSecrets(dataOf(value, "", []), "", []);

/** How large an output is kept, its JSON after redaction: past it, its size alone is said (T134). */
const OUTPUT_CAP_BYTES = 1_000_000;

/** An invocation's output as the hook keeps it (T134): as data, its secrets out as a configurable's, capped. */
export function outputKeptOf(values) {
	const dropped = [];
	const secretShaped = [];
	const output = withoutSecrets(
		dataOf(values, "output", dropped),
		"output",
		secretShaped,
	);
	const bytes = Buffer.byteLength(JSON.stringify(output));
	return {
		...(bytes > OUTPUT_CAP_BYTES ? { outputCut: bytes } : { output }),
		...(dropped.length ? { dropped } : {}),
		...(secretShaped.length ? { secretShaped } : {}),
	};
}
