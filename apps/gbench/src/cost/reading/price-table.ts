// The price table (cost-cache#D11, #D12): the one shipped in the binary, dated, with the project's own rows,
// `prices` in its gbench.json, over it; a model's row found by its id, else by its id without a trailing date.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { type PriceRow, VersionsReading } from "../../versions/reading";
import { DATED_MODEL_ID, OLD_PRICES_FILE } from "./consts";
import shipped from "./price-table.json";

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

/** The rows of `OLD_PRICES_FILE`, where prices stood before gbench.json held them, and what of it can't be read. */
export function oldPricesOf(folder: string): {
	models: Record<string, PriceRow>;
	ignored?: string;
} {
	const file = join(folder, OLD_PRICES_FILE);
	if (!existsSync(file)) return { models: {} };
	try {
		const { models } = JSON.parse(readFileSync(file, "utf8"));
		if (typeof models !== "object" || models === null)
			return { models: {}, ignored: 'no "models" object' };
		const wrong = Object.keys(models).filter(
			(model) => !VersionsReading.isPriced(models[model]),
		);
		return {
			models: Object.fromEntries(
				Object.entries(models as Record<string, PriceRow>).filter(
					([model]) => !wrong.includes(model),
				),
			),
			...(wrong.length
				? { ignored: `${wrong.join(", ")}: not a whole price` }
				: {}),
		};
	} catch (error) {
		return { models: {}, ignored: (error as Error).message };
	}
}

/** The project's rows, or why they cannot be read. */
function projectRowsOf(
	folder: string,
): { models: Record<string, PriceRow> } | { ignored: string } | null {
	try {
		const models = {
			...oldPricesOf(folder).models,
			...VersionsReading.placeOf(folder).config.prices,
		};
		return Object.keys(models).length ? { models } : null;
	} catch (error) {
		return { ignored: (error as Error).message };
	}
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

/** The files the project's prices stand in, in one string (each one's mtime and size; empty when there is none): what a priced answer kept from before is checked against. */
export const projectPricesStampOf = (folder: string): string =>
	[VersionsReading.settingsFileOf(folder), join(folder, OLD_PRICES_FILE)]
		.flatMap((file) => {
			const stat = statSync(file, { throwIfNoEntry: false });
			return stat ? [`${stat.mtimeMs}:${stat.size}`] : [];
		})
		.join("|");
