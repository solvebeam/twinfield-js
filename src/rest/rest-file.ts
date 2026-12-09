import type { RestResponse } from './rest-client.js';

/** File types of the imports and exports of the REST API (`fileType`). */
export type FileType = 'csv' | 'xlsx';

export const FILE_CONTENT_TYPES: Readonly<Record<FileType, string>> = {
	csv: 'text/csv',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** A file of the REST API, e.g. an export of budget lines as CSV or XLSX. */
export interface RestFile {
	/** The bytes of the file. */
	readonly contents: Uint8Array;
	/** E.g. `text/csv`. */
	readonly contentType: string;
	/** From `Content-Disposition`, e.g. `Budget.csv`. */
	readonly fileName: string;
}

/** From a response with `Content-Disposition: attachment; filename=Budget.csv`. */
export function restFileFromResponse(response: RestResponse, defaultName: string): RestFile {
	const disposition = response.headers.get('Content-Disposition') ?? '';
	const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
	const name = match?.[1] === undefined ? defaultName : (decodeURIComponent(match[1]).split(/[/\\]/).pop() ?? '');

	return {
		contents: response.bytes(),
		contentType: response.headers.get('Content-Type') ?? '',
		fileName: name === '' ? defaultName : name,
	};
}
