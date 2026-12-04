/** The project's own prices, at the folder's root, the shipped table's shape (cost-cache#D11). */
export const PROJECT_PRICES_FILE = ".graph-bench/prices.json";
/** A model id's trailing date, `-20251001`: a dated id is priced by its undated row (cost-cache §3 cost). */
export const DATED_MODEL_ID = /-\d{8}$/;
/** Prices are per million tokens. */
export const TOKENS_PER_PRICE = 1_000_000;
/** US-only inference costs this much more (cost-cache#D3). */
export const US_GEO_FACTOR = 1.1;
/** The provider's `inference_geo` that costs more. */
export const US_GEO = "us";
