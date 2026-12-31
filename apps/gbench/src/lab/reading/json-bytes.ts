// A JSON document read as byte ranges, never as values (call-labs#D3): where each member and element sits in the bytes as
// written, whatever its whitespace and key order, so an edit splices only its own bytes.

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;
const OPEN_ARRAY = 0x5b;
const CLOSE_ARRAY = 0x5d;
const COMMA = 0x2c;

export interface Located {
	start: number;
	end: number;
}

const isSpace = (byte: number | undefined) =>
	byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09;

/** Reads a JSON document's structure as byte ranges, never its values. */
export class JsonBytes {
	constructor(readonly bytes: Buffer) {}

	private skipSpace(at: number): number {
		let next = at;
		while (isSpace(this.bytes[next])) next++;
		return next;
	}

	/** Where the value starting at `at` ends (exclusive). */
	private valueEnd(at: number): number {
		const first = this.bytes[at];
		if (first === QUOTE) return this.stringEnd(at);
		if (first === OPEN_OBJECT || first === OPEN_ARRAY) {
			const closing = first === OPEN_OBJECT ? CLOSE_OBJECT : CLOSE_ARRAY;
			let next = this.skipSpace(at + 1);
			if (this.bytes[next] === closing) return next + 1;
			for (;;) {
				if (first === OPEN_OBJECT) {
					next = this.skipSpace(this.stringEnd(next));
					next = this.skipSpace(next + 1);
				}
				next = this.skipSpace(this.valueEnd(next));
				if (this.bytes[next] === closing) return next + 1;
				next = this.skipSpace(next + 1);
			}
		}
		let next = at;
		while (
			next < this.bytes.length &&
			![COMMA, CLOSE_OBJECT, CLOSE_ARRAY].includes(
				this.bytes[next] as number,
			) &&
			!isSpace(this.bytes[next])
		)
			next++;
		return next;
	}

	private stringEnd(at: number): number {
		let next = at + 1;
		while (next < this.bytes.length && this.bytes[next] !== QUOTE)
			next += this.bytes[next] === BACKSLASH ? 2 : 1;
		return next + 1;
	}

	/** The document's value, located. */
	root(): Located {
		const start = this.skipSpace(0);
		return { start, end: this.valueEnd(start) };
	}

	/** An object's members: each key and its value's range. */
	members(
		object: Located,
	): { key: string; keyStart: number; value: Located }[] {
		if (this.bytes[object.start] !== OPEN_OBJECT) return [];
		const found: { key: string; keyStart: number; value: Located }[] = [];
		let next = this.skipSpace(object.start + 1);
		while (next < object.end && this.bytes[next] === QUOTE) {
			const keyEnd = this.stringEnd(next);
			const keyStart = next;
			const key = JSON.parse(
				this.bytes.subarray(next, keyEnd).toString("utf8"),
			);
			const start = this.skipSpace(this.skipSpace(keyEnd) + 1);
			const end = this.valueEnd(start);
			found.push({ key, keyStart, value: { start, end } });
			next = this.skipSpace(end);
			if (this.bytes[next] === COMMA) next = this.skipSpace(next + 1);
		}
		return found;
	}

	/** An array's elements' ranges. */
	elements(array: Located): Located[] {
		if (this.bytes[array.start] !== OPEN_ARRAY) return [];
		const found: Located[] = [];
		let next = this.skipSpace(array.start + 1);
		while (next < array.end && this.bytes[next] !== CLOSE_ARRAY) {
			const end = this.valueEnd(next);
			found.push({ start: next, end });
			next = this.skipSpace(end);
			if (this.bytes[next] === COMMA) next = this.skipSpace(next + 1);
		}
		return found;
	}

	/** The comma just before a member (past any space), or undefined for the first. */
	commaBefore(keyStart: number): number | undefined {
		let at = keyStart;
		while (at > 0 && isSpace(this.bytes[at - 1])) at--;
		return this.bytes[at - 1] === COMMA ? at - 1 : undefined;
	}

	/** Just after the comma that follows a member (past any space), or its end when none follows. */
	afterCommaOf(end: number): number {
		const at = this.skipSpace(end);
		return this.bytes[at] === COMMA ? at + 1 : end;
	}

	isString(at: Located): boolean {
		return this.bytes[at.start] === QUOTE;
	}

	valueOf(at: Located): unknown {
		return JSON.parse(this.bytes.subarray(at.start, at.end).toString("utf8"));
	}
}
