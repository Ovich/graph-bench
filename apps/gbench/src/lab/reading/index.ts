// What the page is told of the labs (page-apart#D1): read from the records and the labs' files, nothing written nor sent.
import { contextCopyOf } from "./context-copy";
import { columnCopy, labList, labPage } from "./lab-page";
import { labsOfCall } from "./lab-reads";

export { labLinkedBy } from "./lab-addresses";
export type { LabReadContext } from "./lab-context";

export const LabReading = {
	list: labList,
	page: labPage,
	columnCopy,
	/** A recorded call's context up to a block, as `{headers, body}`. */
	copy: contextCopyOf,
	/** The labs opened from a call. */
	ofCall: labsOfCall,
};
