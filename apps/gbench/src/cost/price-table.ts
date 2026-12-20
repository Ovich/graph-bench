// The price table (cost-cache#D11, #D12): the one shipped in the binary, dated, with the project's own rows from
// `.graph-bench/prices.json` over it; a model's row found by its id, else by its id without a trailing date.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DATED_MODEL_ID, PROJECT_PRICES_FILE } from "./consts";
import shipped from "./price-table.json";

/** $ per million tokens. */
export interface PriceColumns {
	input: number;
	output: number;
	cache_read: number;
	write_5m: number;
	write_1h: number;
}

interface PriceRow extends PriceColumns {
	cache_min_tokens?: number;
	tier2?: PriceColumns & { over: number };
}

interface PriceFile {
	read: string;
	source: string;
	models: Record<string, PriceRow>;
}

/** The table as priced: where each row came from, and what became of the project's file. */
export interface PriceTable {
	read: string;
	source: string;
	models: Record<string, PriceRow>;
	/** The models the project's file gave, or why it was ignored; absent when the project has none. */
	project?: { models: string[] } | { ignored: string };
	/** The row a call's model is priced by, null when the table has none. */
	rowOf(model: string | undefined): PriceRow | null;
}

const COLUMNS: (keyof PriceColumns)[] = [
	"input",
	"output",
	"cache_read",
	"write_5m",
	"write_1h",
];

const isColumns = (value: unknown): value is PriceColumns =>
	typeof value === "object" &&
	value !== null &&
	COLUMNS.every((column) => {
		const price = (value as Record<string, unknown>)[column];
		return typeof price === "number" && price > 0;
	});

/** The project's rows, or why they cannot be read. */
function projectRowsOf(
	folder: string,
): { models: Record<string, PriceRow> } | { ignored: string } | null {
	let text: string;
	try {
		text = readFileSync(join(folder, PROJECT_PRICES_FILE), "utf8");
	} catch {
		return null;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { ignored: (error as Error).message };
	}
	const models = (parsed as { models?: unknown } | null)?.models;
	if (typeof models !== "object" || models === null)
		return { ignored: 'no "models" object' };
	const wrong = Object.entries(models).find(([, row]) => !isColumns(row));
	if (wrong)
		return {
			ignored: `${wrong[0]} needs ${COLUMNS.join(", ")}, each a number above 0`,
		};
	return { models: models as Record<string, PriceRow> };
}

export function priceTableOf(
	folder: string,
	shippedFile: PriceFile = shipped as PriceFile,
): PriceTable {
	const project = projectRowsOf(folder);
	const models = {
		...shippedFile.models,
		...(project && "models" in project ? project.models : {}),
	};
	return {
		read: shippedFile.read,
		source: shippedFile.source,
		models,
		...(project
			? {
					project:
						"models" in project
							? { models: Object.keys(project.models) }
							: project,
				}
			: {}),
		rowOf: (model) => {
			if (!model) return null;
			return models[model] ?? models[model.replace(DATED_MODEL_ID, "")] ?? null;
		},
	};
}

/** What a request is priced as: its own model, never one named deeper in it; fast mode has prices of its own. */
export function pricedModelOf(request: unknown): string | null {
	const { model, speed } = (request ?? {}) as Record<string, unknown>;
	if (typeof model !== "string" || !model) return null;
	return speed === "fast" ? `${model} fast` : model;
}

/** The project's price file as it stands, in one string (its mtime and size; empty when there is none): what a priced answer kept from before is checked against. */
export function projectPricesStampOf(folder: string): string {
	try {
		const { mtimeMs, size } = statSync(join(folder, PROJECT_PRICES_FILE));
		return `${mtimeMs}:${size}`;
	} catch {
		return "";
	}
}
