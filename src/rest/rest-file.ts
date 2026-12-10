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

/**
 * From a response with `Content-Disposition: attachment; filename=Budget.csv`; `filename*=UTF-8''…` wins over
 * `filename=`. Only the base name is kept, and `defaultName` stands in for an empty name, `.` or `..`.
 */
export function restFileFromResponse(response: RestResponse, defaultName: string): RestFile {
	const disposition = response.headers.get('Content-Disposition') ?? '';
	const raw =
		/filename\*\s*=\s*(?:UTF-8'[^']*')?"?([^";]+)"?/i.exec(disposition)?.[1] ??
		/filename\s*=\s*"?([^";]+)"?/i.exec(disposition)?.[1];
	const name = raw === undefined ? '' : (decodeLeniently(raw).split(/[/\\]/).pop() ?? '');

	return {
		contents: response.bytes(),
		contentType: response.headers.get('Content-Type') ?? '',
		fileName: name === '' || name === '.' || name === '..' ? defaultName : name,
	};
}

/** Percent-decoded, or as given when it is not valid, e.g. `100%.csv`, like `rawurldecode()` in PHP. */
function decodeLeniently(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}
