// `--older-than <n>m|h|d|w` (index slice #1242 §5): an integer above 0 and its unit, in milliseconds; anything else
// is refused (null).
const UNIT_MS = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

export function parseOlderThan(text: string): number | null {
	const match = /^([1-9]\d*)([mhdw])$/.exec(text.trim());
	if (!match?.[1] || !match[2]) return null;
	return Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS];
}
