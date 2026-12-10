import { UnexpectedResponseError } from '../errors.js';
import type { CompanyReference } from '../organisation.js';
import {
	formatPeriod,
	isPeriodBefore,
	type Period,
	type PeriodInput,
	parsePeriod,
	toPeriod,
} from '../period/period.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import {
	sendOnOriginal,
	type TransactionReference,
	transactionReferenceFromXml,
} from '../transaction/transaction-reference.js';
import type { Twinfield } from '../twinfield.js';
import { checkCode } from '../values.js';

/** The periods one detail line of a sales or purchase transaction is spread over. */
export interface SpreadLine {
	/** ID of the detail line within the transaction (`DetailLine.id`), from 1. */
	readonly lineId: number;
	readonly startPeriod: Period;
	readonly endPeriod: Period;
}

/**
 * How a sales or purchase transaction is spread: the intermediate account and the periods, either the same for the
 * whole transaction or per detail line. The intermediate account is the balance sheet account the amounts are moved to
 * in the period of the transaction, and from which they are spread.
 */
export type SpreadSettings =
	| {
			readonly intermediateAccount: string;
			/** The same periods for all detail lines. */
			readonly startPeriod: Period;
			readonly endPeriod: Period;
	  }
	| {
			readonly intermediateAccount: string;
			/** Periods per detail line; lines that are left out are not spread. */
			readonly lines: readonly SpreadLine[];
	  };

/** A detail line to spread, with periods as `Period` or `'2026/01'`. */
export interface SpreadLineInput {
	readonly lineId: number;
	readonly startPeriod: PeriodInput;
	readonly endPeriod: PeriodInput;
}

/**
 * The spread settings to post: `{ intermediateAccount: '2500', startPeriod: '2026/01', endPeriod: '2026/12' }`, or per
 * line: `{ intermediateAccount: '2500', lines: [{ lineId: 2, startPeriod: '2026/01', endPeriod: '2026/06' }] }`.
 */
export type SpreadSettingsInput =
	| {
			readonly intermediateAccount: string;
			readonly startPeriod: PeriodInput;
			readonly endPeriod: PeriodInput;
	  }
	| {
			readonly intermediateAccount: string;
			readonly lines: readonly SpreadLineInput[];
	  };

/**
 * The spread of a sales or purchase transaction: the original transaction, the spread settings and the transactions
 * Twinfield made for it. One of those moves the amounts of the detail lines to the intermediate account in the period
 * of the original; the others spread them from there over the periods.
 */
export interface Spread {
	readonly original: TransactionReference;
	/** `null` when the transaction has no spread settings. */
	readonly settings: SpreadSettings | null;
	/** The transactions Twinfield made for the spread; read them with `journalTransactions`. Empty when there are none. */
	readonly spreadTransactions: readonly TransactionReference[];
}

/**
 * Spreads of sales and purchase transactions: read, spread a final or a provisional transaction over a number of
 * periods (the whole transaction or per detail line), and undo that.
 *
 * ```ts
 * const spreads = twinfield.company('1000').spreadTransactions;
 *
 * const spread = await spreads.postFinal('INK', 202600001, {
 *   intermediateAccount: '2500',
 *   startPeriod: '2026/01',
 *   endPeriod: '2026/12',
 * });
 *
 * for (const { dayBook, number } of spread.spreadTransactions) console.log(dayBook, number);
 * ```
 *
 * Settings with `lines` spread per detail line (`postfinalbylines`). When the periods of all lines are the period of
 * the transaction itself, Twinfield removes the spread instead, as `undo()` does. Other refusals are thrown as
 * `ProcessXmlError`.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/spread-transactions/
 */
export class SpreadTransactionResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * The spread of a sales or purchase transaction: its settings and spread transactions.
	 *
	 * @param dayBook Sales or purchase day book code, e.g. `INK`.
	 * @throws TransactionNotFoundError When there is no such transaction.
	 */
	get(dayBook: string, number: number, signal?: AbortSignal): Promise<Spread> {
		return this.#send('getspreadtransactioninfo', dayBook, number, undefined, signal);
	}

	/**
	 * Spreads a final transaction.
	 *
	 * @throws ProcessXmlError When Twinfield refuses it, e.g. for a provisional transaction.
	 */
	postFinal(dayBook: string, number: number, settings: SpreadSettingsInput, signal?: AbortSignal): Promise<Spread> {
		return this.#send('lines' in settings ? 'postfinalbylines' : 'postfinal', dayBook, number, settings, signal);
	}

	/**
	 * Spreads a provisional transaction.
	 *
	 * @throws ProcessXmlError When Twinfield refuses it, e.g. for a final transaction.
	 */
	postProvisional(
		dayBook: string,
		number: number,
		settings: SpreadSettingsInput,
		signal?: AbortSignal,
	): Promise<Spread> {
		const action = 'lines' in settings ? 'postprovisionalbylines' : 'postprovisional';

		return this.#send(action, dayBook, number, settings, signal);
	}

	/** Removes the spread of a provisional transaction: the spread transactions, the settings and the link. */
	async undo(dayBook: string, number: number, signal?: AbortSignal): Promise<void> {
		await this.#send('undo', dayBook, number, undefined, signal);
	}

	async #send(
		action: string,
		dayBook: string,
		number: number,
		settings: SpreadSettingsInput | undefined,
		signal: AbortSignal | undefined,
	): Promise<Spread> {
		const content = settings === undefined ? [] : [settingsXml(settings)];
		const { response, company } = await sendOnOriginal(
			this.#twinfield,
			'Spreads',
			'spread',
			action,
			dayBook,
			number,
			content,
			signal,
		);

		return spreadFromXml(response, company);
	}
}

function checkPeriods(start: Period, end: Period, what: string): void {
	if (isPeriodBefore(end, start)) {
		throw new RangeError(`End period ${formatPeriod(end)}${what} is before start period ${formatPeriod(start)}.`);
	}
}

function checkLineId(lineId: number): void {
	if (!Number.isInteger(lineId) || lineId < 1) {
		throw new RangeError(`Line ID must be 1 or more, ${lineId} given.`);
	}
}

function settingsXml(settings: SpreadSettingsInput): XmlFragment {
	const account = element('dim1', checkCode(settings.intermediateAccount));

	if (!('lines' in settings)) {
		const start = toPeriod(settings.startPeriod);
		const end = toPeriod(settings.endPeriod);

		checkPeriods(start, end, '');

		return element(
			'settings',
			account,
			element('startperiod', formatPeriod(start)),
			element('endperiod', formatPeriod(end)),
		);
	}

	if (settings.lines.length === 0) {
		throw new TypeError('Spread settings by lines need at least one line.');
	}

	const ids = settings.lines.map((line) => line.lineId);

	if (new Set(ids).size !== ids.length) {
		throw new TypeError('Spread settings by lines have the same line ID more than once.');
	}

	return element(
		'settings',
		account,
		element(
			'linessettings',
			settings.lines.map((line) => {
				const start = toPeriod(line.startPeriod);
				const end = toPeriod(line.endPeriod);

				checkLineId(line.lineId);
				checkPeriods(start, end, ` of line ${line.lineId}`);

				return element(
					'linesettings',
					element('lineid', line.lineId),
					element('startperiod', formatPeriod(start)),
					element('endperiod', formatPeriod(end)),
				);
			}),
		),
	);
}

function spreadFromXml(spread: XmlReader, company: CompanyReference): Spread {
	const settings = spread.nullableChild('settings');
	// Twinfield leaves <spreadtransactions> out when there are none: after `undo`, and after a spread by lines that
	// removes the spread.
	const transactions = spread.nullableChild('spreadtransactions')?.list('spreadtransaction') ?? [];

	return {
		original: transactionReferenceFromXml(spread.child('original'), company),
		settings: settings === null ? null : settingsFromXml(settings),
		spreadTransactions: transactions.map((transaction) => transactionReferenceFromXml(transaction, company)),
	};
}

function periodFromXml(parent: XmlReader, name: string): Period {
	try {
		return parsePeriod(parent.string(name));
	} catch (error) {
		if (error instanceof RangeError) {
			throw parent.child(name).invalid('a period yyyy/pp');
		}

		throw error;
	}
}

function settingsFromXml(settings: XmlReader): SpreadSettings {
	const intermediateAccount = settings.string('dim1');
	const lines = settings.nullableChild('linessettings');

	try {
		if (lines === null) {
			const startPeriod = periodFromXml(settings, 'startperiod');
			const endPeriod = periodFromXml(settings, 'endperiod');

			checkPeriods(startPeriod, endPeriod, '');

			return { intermediateAccount, startPeriod, endPeriod };
		}

		return {
			intermediateAccount,
			lines: lines.list('linesettings').map((line) => {
				const lineId = line.int('lineid');
				const startPeriod = periodFromXml(line, 'startperiod');
				const endPeriod = periodFromXml(line, 'endperiod');

				checkLineId(lineId);
				checkPeriods(startPeriod, endPeriod, ` of line ${lineId}`);

				return { lineId, startPeriod, endPeriod };
			}),
		};
	} catch (error) {
		if (error instanceof RangeError) {
			throw new UnexpectedResponseError(`${settings.path} is not valid: ${error.message}`, { cause: error });
		}

		throw error;
	}
}
