/**
 * The REST API identifies organisations, companies and everything in them by GUID
 * (`ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9`), not by code. The SDK keeps GUIDs as lower-case strings.
 */

/** The REST API uses the empty GUID for "none", e.g. a budget line without cost center. */
export const EMPTY_GUID = '00000000-0000-0000-0000-000000000000';

export function isGuid(value: string): boolean {
	return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/**
 * The GUID in lower case.
 *
 * @throws TypeError When it is not a GUID, e.g. a code such as `1000`.
 */
export function toGuid(value: string, field = 'ID'): string {
	if (!isGuid(value)) {
		throw new TypeError(`${field} "${value}" is not a GUID, e.g. "ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9".`);
	}

	return value.toLowerCase();
}
