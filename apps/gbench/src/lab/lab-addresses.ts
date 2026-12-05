// A lab's addresses (call-labs#D15): `lab:<name>`, `v:<variant>`, `v:<variant>/t:<n>`, `v:<variant>/t:<n>/ask:<k>`;
// a call `<graph_id>/<run>/<call>[:<block>]`; and the rules a lab's name follows (call-labs#D12).

export type LabAddress =
	| { kind: "lab"; lab: string }
	| { kind: "variant"; variant: string }
	| { kind: "try"; variant: string; n: number }
	| { kind: "ask"; variant: string; n: number; k: number };

export interface CallAddress {
	graphId: string;
	run: string;
	n: number;
	block?: string;
}

/** `lab:<name>` or a `v:` address; undefined for anything else. */
export function labAddressOf(typed: string): LabAddress | undefined {
	const lab = /^lab:([^/]+)$/.exec(typed);
	if (lab?.[1]) return { kind: "lab", lab: lab[1] };
	const variant = /^v:([^/]+)(?:\/t:(\d+)(?:\/ask:(\d+))?)?$/.exec(typed);
	if (!variant?.[1]) return undefined;
	const [, name, n, k] = variant;
	if (n === undefined) return { kind: "variant", variant: name };
	if (k === undefined) return { kind: "try", variant: name, n: Number(n) };
	return { kind: "ask", variant: name, n: Number(n), k: Number(k) };
}

/** The lab a verb's answer names, `gbench://<project>/lab:<name>`; undefined for a graph's address. */
export function labLinkedBy(link: string): string | undefined {
	const named = labAddressOf(link.replace(/^gbench:\/\/[^/]*\//, ""));
	return named?.kind === "lab" ? named.lab : undefined;
}

/** `research_py/r1/0004` or `research_py/r1/0004:messages[0].content[0]`. */
export function callAddressOf(typed: string): CallAddress | undefined {
	const match = /^([^/]+)\/([^/]+)\/(\d+)(?::(.+))?$/.exec(typed);
	if (!match?.[1] || !match[2] || !match[3]) return undefined;
	return {
		graphId: match[1],
		run: match[2],
		n: Number(match[3]),
		...(match[4] ? { block: match[4] } : {}),
	};
}

export const callNumber = (n: number): string => String(n).padStart(4, "0");

export function variantAddress(variant: string): string {
	return `v:${variant}`;
}

export function tryAddress(variant: string, n: number): string {
	return `v:${variant}/t:${n}`;
}

/** What a lab's name may hold: it names a folder and goes bare into a command line. */
const LAB_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** A lab's name is refused when it reads as something else (G2's run-label rules, call-labs#D12). */
export function labNameRefusal(
	name: string,
	graphIds: string[],
	taken: string[],
): string | undefined {
	if (name.trim() === "") return "a lab's name can't be empty";
	if (/^\d+$/.test(name)) return `lab name ${name} is a number; give it a word`;
	if (name.startsWith("@"))
		return `lab name ${name} starts with @, kept for @last and @interrupted`;
	if (/[/:\s'"]/.test(name))
		return `lab name ${name} holds a / : quote or space, which an address reads`;
	// SECURITY.md: a name is a folder under the project's labs, so never `.`, `..` or a `\`
	if (!LAB_NAME.test(name))
		return `lab name ${name} holds a character other than letters, digits, _ . - or starts with . or -`;
	if (/-\d+$/.test(name))
		return `lab name ${name} ends in -<n>, the form of its variants`;
	if (graphIds.includes(name)) return `lab name ${name} is a graph_id`;
	if (taken.includes(name))
		return `lab name ${name} is taken by a lab or a variant`;
	return undefined;
}

/**
 * A name `labNameRefusal` accepts, near the refused one, for a `next:` that runs as printed in sh and PowerShell
 * (call-labs#D12, v1-F4): no `@`, no quote, no `-<n>` end, never a bare number, then `_lab`, `_lab2`… while taken.
 */
export function acceptedLabNameNear(
	refused: string,
	graphIds: string[],
	taken: string[],
): string {
	const cleaned = refused
		.replace(/^@+/, "")
		.replace(/[^\w-]+/g, "_")
		.replace(/^-+/, "")
		.replace(/-(\d+)$/, "_$1");
	const base =
		cleaned === "" || /^\d+$/.test(cleaned) ? `lab_${cleaned}` : cleaned;
	for (let n = 1; ; n++) {
		const name =
			n === 1 ? base : n === 2 ? `${base}_lab` : `${base}_lab${n - 1}`;
		if (!labNameRefusal(name, graphIds, taken)) return name;
	}
}

/** The variant name after the lab's last: `<lab>-2`, `<lab>-3`… */
export function nextVariantName(lab: string, taken: string[]): string {
	for (let n = 2; ; n++) {
		const name = `${lab}-${n}`;
		if (!taken.includes(name)) return name;
	}
}
