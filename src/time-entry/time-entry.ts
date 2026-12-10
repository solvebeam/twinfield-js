import { UnexpectedResponseError } from '../errors.js';
import type { NamedReference } from '../office/office.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { toAmount, toUnitPrice } from '../values.js';

/** `direct`: time on a project; `indirect`: not for a project of a customer; `personal`: e.g. leave. */
export type TimeEntryType = 'direct' | 'indirect' | 'personal';

const TYPES: Readonly<Record<string, TimeEntryType>> = {
	DIRECT: 'direct',
	INDIRECT: 'indirect',
	PERSONAL: 'personal',
};

/** The rate of a line, with the prices Twinfield applied. */
export interface TimeEntryRate {
	/** E.g. `T001`. */
	readonly code: string;
	readonly name: string | null;
	readonly shortName: string | null;
	/** Cost price per unit, four decimals, e.g. `'15.0000'`. */
	readonly internalPrice: string;
	/** Selling price per unit, four decimals. */
	readonly externalPrice: string;
	/** The units the prices are for, as Twinfield gives them, e.g. `'15.00'` or `'1'`. */
	readonly units: string;
}

/** A time line (`<line type="TIME">`) as Twinfield saved it. */
export interface TimeLine {
	readonly id: number;
	/** See `TimeLineInput.duration` for the unit. */
	readonly duration: number;
	/** Cost of the line, e.g. `'240.00'`. */
	readonly internalValue: string;
	/** Selling value of the line. */
	readonly externalValue: string;
	readonly description: string | null;
	readonly billable: boolean;
	readonly rate: TimeEntryRate;
	/** E.g. `EUR`. */
	readonly currency: string;
}

/** A quantity line (`<line type="QUANTITY">`), e.g. kilometres, as Twinfield saved it. */
export interface QuantityLine {
	readonly id: number;
	/** The number of units, e.g. `'1.5'`, as Twinfield gives it. */
	readonly quantity: string;
	readonly internalValue: string;
	readonly externalValue: string;
	readonly billable: boolean;
	readonly rate: TimeEntryRate;
	readonly currency: string;
}

/** A saved time entry (`<teq>`): the time of a user on a date, with what Twinfield added. */
export interface TimeEntry {
	readonly company: CompanyReference;
	readonly type: TimeEntryType;
	readonly user: NamedReference;
	/** `yyyy-mm-dd`. */
	readonly date: string;
	/** `prj1`; `null` when not given. */
	readonly project: NamedReference | null;
	/** `prj2`; `null` when not given. */
	readonly activity: NamedReference | null;
	/** Code of the customer of the project (`accountsreceivable`), `null` when there is none. */
	readonly customer: string | null;
	/** Who authorises the time, `null` when there is nobody. */
	readonly authoriser: NamedReference | null;
	readonly timeLines: readonly TimeLine[];
	readonly quantityLines: readonly QuantityLine[];
}

/** @internal A `<teq>` of a response. */
export function timeEntryFromXml(teq: XmlReader, organisation: Organisation): TimeEntry {
	const header = teq.child('header');
	const typeElement = header.child('code');
	const type = TYPES[typeElement.text()];

	if (type === undefined) {
		throw typeElement.invalid('DIRECT, INDIRECT or PERSONAL');
	}

	const date = header.nullableDate('date');

	if (date === null) {
		throw new UnexpectedResponseError(`${header.path}/date is empty.`);
	}

	const timeLines: TimeLine[] = [];
	const quantityLines: QuantityLine[] = [];

	for (const line of teq.child('lines').list('line')) {
		const lineType = line.attribute('type');

		if (lineType === 'TIME') {
			timeLines.push(timeLineFromXml(line));
		} else if (lineType === 'QUANTITY') {
			quantityLines.push(quantityLineFromXml(line));
		} else {
			throw new UnexpectedResponseError(`${line.path}/@type is "${lineType}", expected TIME or QUANTITY.`);
		}
	}

	const customer = header.nullableChild('accountsreceivable')?.text() ?? '';

	return {
		company: { organisation, code: header.string('office') },
		type,
		user: namedReference(header.child('user')),
		date,
		project: optionalReference(header, 'prj1'),
		activity: optionalReference(header, 'prj2'),
		customer: customer === '' ? null : customer,
		authoriser: optionalReference(header, 'authoriser'),
		timeLines,
		quantityLines,
	};
}

function timeLineFromXml(line: XmlReader): TimeLine {
	const duration = line.child('duration');
	const description = line.nullableChild('description')?.text() ?? '';

	return {
		id: line.intAttribute('id'),
		duration: line.int('duration'),
		internalValue: amountAttribute(duration, 'internal'),
		externalValue: amountAttribute(duration, 'external'),
		description: description === '' ? null : description,
		billable: flag(line.child('billable')),
		rate: rateFromXml(line.child('ratecode')),
		currency: line.string('currency'),
	};
}

function quantityLineFromXml(line: XmlReader): QuantityLine {
	const value = line.child('value1');

	// A correction can be negative.
	if (!/^-?\d+(\.\d+)?$/.test(value.text())) {
		throw value.invalid('a quantity');
	}

	return {
		id: line.intAttribute('id'),
		quantity: value.text(),
		internalValue: amountAttribute(value, 'internal'),
		externalValue: amountAttribute(value, 'external'),
		billable: flag(line.child('billable1')),
		rate: rateFromXml(line.child('ratecode1')),
		currency: line.string('currency1'),
	};
}

function rateFromXml(rate: XmlReader): TimeEntryRate {
	if (rate.text() === '') {
		throw rate.invalid('a rate code');
	}

	const units = rate.attribute('units');

	if (!/^\d+(\.\d+)?$/.test(units)) {
		throw new UnexpectedResponseError(`${rate.path}/@units is "${units}", expected a number.`);
	}

	return {
		...namedReference(rate),
		internalPrice: unitPriceAttribute(rate, 'internal'),
		externalPrice: unitPriceAttribute(rate, 'external'),
		units,
	};
}

/** `1` or `0`. */
function flag(element: XmlReader): boolean {
	switch (element.text()) {
		case '1':
			return true;
		case '0':
			return false;
		default:
			throw element.invalid('1 or 0');
	}
}

function amountAttribute(element: XmlReader, name: string): string {
	const value = element.attribute(name);

	try {
		return toAmount(value);
	} catch {
		throw new UnexpectedResponseError(`${element.path}/@${name} is "${value}", expected an amount.`);
	}
}

function unitPriceAttribute(element: XmlReader, name: string): string {
	const value = element.attribute(name);

	try {
		return toUnitPrice(value);
	} catch {
		throw new UnexpectedResponseError(`${element.path}/@${name} is "${value}", expected a price.`);
	}
}

/** `<user name="John Doe" shortname="John">JDOE</user>`. */
function namedReference(element: XmlReader): NamedReference {
	const code = element.text();

	if (code === '') {
		throw new UnexpectedResponseError(`${element.path} is empty.`);
	}

	const name = element.node.attributes.name ?? '';
	const shortName = element.node.attributes.shortname ?? '';

	return { code, name: name === '' ? null : name, shortName: shortName === '' ? null : shortName };
}

/** A reference Twinfield may leave out or leave empty. */
function optionalReference(header: XmlReader, name: string): NamedReference | null {
	const element = header.nullableChild(name);

	return element === null || element.text() === '' ? null : namedReference(element);
}
