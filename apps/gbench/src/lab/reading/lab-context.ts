// What a reading of the labs is handed.
import type { RecordsReader } from "../../records/reader";

/** What a read of the labs needs: the records, and where it says what a name was taken for. */
export interface LabReadContext {
	records: RecordsReader;
	notes?: string[];
}
