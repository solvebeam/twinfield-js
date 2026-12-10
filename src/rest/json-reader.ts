import { isValidDateTime } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import { EMPTY_GUID, isGuid } from '../guid.js';

type JsonObject = Readonly<Record<string, unknown>>;

function isObject(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/**
 * A strict reader for a JSON object of the REST API: every method checks the type and says where a value is
 * wrong, e.g. `items[2]/code is 12, expected a non-empty string.`
 *
 * Numbers that may have decimals are read as exact strings ({@link decimal}), dates as ISO strings.
 */
export class JsonReader {
	readonly #data: JsonObject;
	/** The path for error messages, e.g. `items[2]`; empty for the root. */
	readonly path: string;

	constructor(data: JsonObject, path = '') {
		this.#data = data;
		this.path = path;
	}

	/** @throws UnexpectedResponseError When the JSON is invalid or not an object. */
	static parse(json: string): JsonReader {
		const data = parseJson(json);

		if (!isObject(data)) {
			throw new UnexpectedResponseError('The response is not a JSON object.');
		}

		return new JsonReader(data);
	}

	/** A body that is a JSON array of objects. */
	static parseList(json: string): JsonReader[] {
		const data = parseJson(json);

		if (!Array.isArray(data)) {
			throw new UnexpectedResponseError('The response is not a JSON array.');
		}

		return objects(data, '');
	}

	/** The decoded object, e.g. to keep a raw copy. */
	toJSON(): JsonObject {
		return this.#data;
	}

	/** Whether the property is there and not `null`. */
	has(name: string): boolean {
		return this.#data[name] !== undefined && this.#data[name] !== null;
	}

	/** A non-empty string. */
	string(name: string): string {
		const value = this.#value(name);

		if (typeof value !== 'string' || value === '') {
			throw this.invalid(name, 'a non-empty string');
		}

		return value;
	}

	/** A string that may be empty, `null` or left out; all give `null`. */
	nullableString(name: string): string | null {
		const value = this.#data[name] ?? null;

		if (value === null || value === '') {
			return null;
		}

		if (typeof value !== 'string') {
			throw this.invalid(name, 'a string');
		}

		return value;
	}

	/** A GUID, in lower case. */
	uuid(name: string): string {
		const value = this.#value(name);

		if (typeof value !== 'string' || !isGuid(value)) {
			throw this.invalid(name, 'a GUID');
		}

		return value.toLowerCase();
	}

	/** Like {@link uuid}, but `null`, left out and the empty GUID (the REST API's "none") give `null`. */
	nullableUuid(name: string): string | null {
		if (!this.has(name)) {
			return null;
		}

		const uuid = this.uuid(name);

		return uuid === EMPTY_GUID ? null : uuid;
	}

	/** A safe whole number. */
	int(name: string): number {
		const value = this.#value(name);

		if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
			throw this.invalid(name, 'a whole number');
		}

		return value;
	}

	nullableInt(name: string): number | null {
		return this.has(name) ? this.int(name) : null;
	}

	bool(name: string): boolean {
		const value = this.#value(name);

		if (typeof value !== 'boolean') {
			throw this.invalid(name, 'true or false');
		}

		return value;
	}

	nullableBool(name: string): boolean | null {
		return this.has(name) ? this.bool(name) : null;
	}

	/**
	 * A JSON number as an exact string, e.g. `21`, `121.1` or `-0.5`. JavaScript reads JSON numbers as doubles; like
	 * twinfield-php, a fraction is rounded to 15 significant digits, which gives back every decimal with up to 15
	 * digits, as Twinfield sends them, and drops float noise such as `0.30000000000000004`.
	 */
	decimal(name: string): string {
		const value = this.#value(name);

		if (typeof value !== 'number' || !Number.isFinite(value)) {
			throw this.invalid(name, 'a number');
		}

		const text = Number.isInteger(value) ? String(value + 0) : String(Number(value.toPrecision(15)));

		if (!/^-?\d+(\.\d+)?$/.test(text)) {
			throw this.invalid(name, 'a number without exponent');
		}

		return text;
	}

	nullableDecimal(name: string): string | null {
		return this.has(name) ? this.decimal(name) : null;
	}

	/** A money amount with at most two decimals, as a string with two decimals: `121.1` → `'121.10'`. */
	amount(name: string): string {
		const [whole = '', fraction = ''] = this.decimal(name).split('.');

		if (fraction.length > 2) {
			throw this.invalid(name, 'an amount with at most 2 decimals');
		}

		return `${whole}.${fraction.padEnd(2, '0')}`;
	}

	nullableAmount(name: string): string | null {
		return this.has(name) ? this.amount(name) : null;
	}

	/** A date and time such as `2026-03-15T00:00:00` or `2026-03-15T10:12:45.123Z`, as sent. */
	dateTime(name: string): string {
		const value = this.#value(name);
		const match = typeof value === 'string' ? DATE_TIME.exec(value) : null;
		const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] =
			match?.slice(1, 7).map((field) => Number(field ?? 0)) ?? [];

		if (typeof value !== 'string' || match === null || !isValidDateTime(year, month, day, hour, minute, second)) {
			throw this.invalid(name, 'a date and time');
		}

		return value;
	}

	nullableDateTime(name: string): string | null {
		return this.has(name) ? this.dateTime(name) : null;
	}

	/**
	 * A moment such as `createdAt`, in UTC, e.g. `2023-03-16T22:09:13.1903182Z`. The REST API sends them with `Z`,
	 * but not always; without a zone the value is UTC as well, so `Z` is added.
	 */
	timestamp(name: string): string {
		const value = this.dateTime(name);

		if (/(Z|[+-]\d{2}:\d{2})$/.test(value)) {
			return value;
		}

		return value.length === 10 ? `${value}T00:00:00Z` : `${value}Z`;
	}

	nullableTimestamp(name: string): string | null {
		return this.has(name) ? this.timestamp(name) : null;
	}

	/** A date without time such as `2021-04-26T00:00:00`, as `yyyy-mm-dd`. */
	date(name: string): string {
		return this.dateTime(name).slice(0, 10);
	}

	nullableDate(name: string): string | null {
		return this.has(name) ? this.date(name) : null;
	}

	/** One of the given values. */
	enum<T extends string | number>(name: string, values: readonly T[]): T {
		const value = this.#value(name);
		const found = values.find((candidate) => candidate === value);

		if (found === undefined) {
			throw this.invalid(name, `one of ${values.join(', ')}`);
		}

		return found;
	}

	nullableEnum<T extends string | number>(name: string, values: readonly T[]): T | null {
		return this.has(name) ? this.enum(name, values) : null;
	}

	object(name: string): JsonReader {
		const value = this.#value(name);

		if (!isObject(value)) {
			throw this.invalid(name, 'an object');
		}

		return new JsonReader(value, this.#childPath(name));
	}

	nullableObject(name: string): JsonReader | null {
		return this.has(name) ? this.object(name) : null;
	}

	/** An array of objects. Missing or `null` gives an empty list: the REST API leaves out empty arrays. */
	list(name: string): JsonReader[] {
		if (!this.has(name)) {
			return [];
		}

		const value = this.#data[name];

		if (!Array.isArray(value)) {
			throw this.invalid(name, 'an array');
		}

		return objects(value, this.#childPath(name));
	}

	/** An array of strings; missing or `null` gives an empty list. */
	strings(name: string): string[] {
		if (!this.has(name)) {
			return [];
		}

		const value = this.#data[name];

		if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
			throw this.invalid(name, 'an array of strings');
		}

		return value as string[];
	}

	/** An object with string values, such as translations (`{"nl-NL": "Fiets"}`); missing or `null` gives `{}`. */
	stringMap(name: string): Record<string, string> {
		if (!this.has(name)) {
			return {};
		}

		const value = this.#data[name];

		if (!isObject(value) || !Object.values(value).every((item) => typeof item === 'string')) {
			throw this.invalid(name, 'an object with strings');
		}

		return { ...(value as Record<string, string>) };
	}

	/** An error for a value that is not what the SDK expects. */
	invalid(name: string, expected: string): UnexpectedResponseError {
		return new UnexpectedResponseError(
			`${this.#childPath(name)} is ${JSON.stringify(this.#data[name] ?? null)}, expected ${expected}.`,
		);
	}

	#value(name: string): unknown {
		if (!Object.hasOwn(this.#data, name)) {
			throw new UnexpectedResponseError(`${this.#childPath(name)} is missing.`);
		}

		const value = this.#data[name];

		if (value === null) {
			throw new UnexpectedResponseError(`${this.#childPath(name)} is null.`);
		}

		return value;
	}

	#childPath(name: string): string {
		return this.path === '' ? name : `${this.path}/${name}`;
	}
}

function parseJson(json: string): unknown {
	try {
		return JSON.parse(json) as unknown;
	} catch (error) {
		throw new UnexpectedResponseError(`The response is not valid JSON: ${(error as Error).message}`, {
			cause: error,
		});
	}
}

function objects(items: readonly unknown[], path: string): JsonReader[] {
	return items.map((item, index) => {
		const itemPath = `${path}[${index}]`;

		if (!isObject(item)) {
			throw new UnexpectedResponseError(`${itemPath} is not a JSON object.`);
		}

		return new JsonReader(item, itemPath);
	});
}
