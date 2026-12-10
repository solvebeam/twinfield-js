/**
 * Whether the fields form a date and time that exists: no 31 February, no hour 24. Years are 1000–9999, as
 * Twinfield writes them with four digits.
 */
export function isValidDateTime(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): boolean {
	if (year < 1000 || year > 9999) {
		return false;
	}

	const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));

	// Date.UTC rolls over (month 13, 31 February, 25:00), so only a valid date keeps its fields.
	return (
		date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day &&
		date.getUTCHours() === hour &&
		date.getUTCMinutes() === minute &&
		date.getUTCSeconds() === second
	);
}

/** `yyyy-mm-dd` of an existing date, or `undefined`. */
export function parseIsoDate(value: string): { year: number; month: number; day: number } | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

	if (match === null) {
		return undefined;
	}

	const [year, month, day] = match.slice(1).map(Number) as [number, number, number];

	return isValidDateTime(year, month, day) ? { year, month, day } : undefined;
}

/**
 * `yyyy-mm-dd` or `yyyy-mm-ddThh:mm:ss` of an existing moment, as `yyyy-mm-ddThh:mm:ss` (a date at midnight).
 *
 * @throws TypeError For another format or a date that does not exist.
 */
export function toDateTime(value: string, what: string): string {
	const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?$/.exec(value);
	const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] =
		match?.slice(1).map((field) => Number(field ?? 0)) ?? [];

	if (match === null || !isValidDateTime(year, month, day, hour, minute, second)) {
		throw new TypeError(`${what} must be yyyy-mm-dd or yyyy-mm-ddThh:mm:ss, "${value}" given.`);
	}

	return value.length === 10 ? `${value}T00:00:00` : value;
}

/** `yyyy-mm-dd` as Twinfield writes it in XML: `yyyymmdd`. @throws TypeError For another format. */
export function toXmlDate(value: string, what: string): string {
	if (parseIsoDate(value) === undefined) {
		throw new TypeError(`${what} must be a date yyyy-mm-dd, "${value}" given.`);
	}

	return value.replaceAll('-', '');
}

const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * A moment for the REST API: a `Date` as an ISO string in UTC, or a string `yyyy-mm-ddThh:mm:ss` with `Z` or an
 * offset, as given.
 *
 * @throws TypeError For an invalid `Date`, or a string without time zone or that is not a moment.
 */
export function toMoment(value: Date | string, what: string): string {
	if (value instanceof Date) {
		if (Number.isNaN(value.getTime())) {
			throw new TypeError(`${what} is not a valid moment.`);
		}

		return value.toISOString();
	}

	if (!MOMENT.test(value) || Number.isNaN(new Date(value).getTime())) {
		throw new TypeError(`${what} must be a Date or yyyy-mm-ddThh:mm:ss with Z or an offset, "${value}" given.`);
	}

	return value;
}
