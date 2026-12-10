import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import type { ProcessXmlResult } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	type Currency,
	type CurrencyChanges,
	type CurrencyInput,
	type CurrencySummary,
	currencyElement,
	currencyFromXml,
	currencyStatusFromXml,
	currencyXml,
	mergeCurrency,
} from './currency.js';
import { CurrencyAlreadyExistsError, CurrencyNotFoundError } from './currency-errors.js';

/**
 * Currencies of the company and their exchange rates.
 *
 * ```ts
 * const currencies = twinfield.company('1000').currencies;
 *
 * for await (const summary of currencies.search()) console.log(summary.code, summary.name);
 *
 * const usd = await currencies.get('USD');
 * const rate = currencyRateOn(usd, '2026-03-15')?.rate;
 *
 * await currencies.create({ code: 'GBP', name: 'Pound sterling', rates: [{ startDate: '2026-01-01', rate: '0.8650' }] });
 * await currencies.update('USD', { rates: [{ startDate: '2026-07-01', rate: '1.0912' }] });
 * await currencies.delete('GBP');
 * ```
 *
 * Twinfield has no `<read>` for currencies, and a `<currency>` request for an unknown code creates it. So `get()`,
 * `update()` and `delete()` first check in the Finder that the code exists: a read never creates a currency.
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/currencies/
 */
export class CurrencyResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** Currencies by code and name, e.g. `search('U*').inCode().get()`. Finder type `CUR`. */
	search(pattern = '*'): CodeNameSearch<CurrencySummary> {
		const query = this.#twinfield.finder(FinderType.Currencies).pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('currency'));
	}

	/** Whether the company has a currency with exactly this code (one Finder request). */
	async exists(code: string, signal?: AbortSignal): Promise<boolean> {
		const page = await this.search(code).inCode().get(signal);

		return page.items.some((summary) => summary.code === code);
	}

	/**
	 * The currency with its rates. Two requests: a Finder check, then the currency itself.
	 *
	 * @throws CurrencyNotFoundError When there is no currency with this code.
	 */
	async get(code: string, signal?: AbortSignal): Promise<Currency> {
		await this.#mustExist(code, signal);

		return this.#read(code, signal);
	}

	/** The currency, or `undefined` when there is no currency with this code. */
	async find(code: string, signal?: AbortSignal): Promise<Currency | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof CurrencyNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates a currency. Checks first, so an existing currency is never overwritten.
	 *
	 * @throws CurrencyAlreadyExistsError When the code is already in use.
	 */
	async create(currency: CurrencyInput, signal?: AbortSignal): Promise<Currency> {
		currencyXml(currency, this.#companyCode());

		if (await this.exists(currency.code, signal)) {
			throw new CurrencyAlreadyExistsError(currency.code);
		}

		return this.save(currency, signal);
	}

	/**
	 * Changes a currency. Reads it first: the values and rates you leave out are kept.
	 *
	 * @throws CurrencyNotFoundError When there is no currency with this code.
	 */
	async update(code: string, changes: CurrencyChanges, signal?: AbortSignal): Promise<Currency> {
		return this.save(mergeCurrency(await this.get(code, signal), changes), signal);
	}

	/**
	 * Creates the currency, or saves over it when the code exists (no existence check). Reads it back afterwards, so
	 * you always get all rates.
	 */
	async save(currency: CurrencyInput, signal?: AbortSignal): Promise<Currency> {
		await this.#twinfield.processXml(currencyXml(currency, this.#companyCode()), signal);

		return this.#read(currency.code, signal);
	}

	/**
	 * Deletes the currency.
	 *
	 * @throws CurrencyNotFoundError When there is no currency with this code.
	 */
	async delete(code: string, signal?: AbortSignal): Promise<void> {
		const company = this.#companyCode();

		await this.#mustExist(code, signal);

		const request = elementWithAttributes(
			'currency',
			{ status: 'deleted' },
			element('office', company),
			element('code', code),
		);
		const status = currencyStatusFromXml(currency(await this.#twinfield.processXml(request, signal)));

		if (status !== 'deleted') {
			throw new UnexpectedResponseError(`Currency ${code} is still ${status} after deleting it.`);
		}
	}

	async #mustExist(code: string, signal?: AbortSignal): Promise<void> {
		this.#companyCode();

		if (!(await this.exists(code, signal))) {
			throw new CurrencyNotFoundError(code);
		}
	}

	/** Reads a currency that exists: a `<currency>` with only office and code returns it. */
	async #read(code: string, signal?: AbortSignal): Promise<Currency> {
		const request = element('currency', element('office', this.#companyCode()), element('code', code));
		const result = await this.#twinfield.processXml(request, signal);

		return currencyFromXml(currency(result), (await this.#twinfield.companyReference(signal)).organisation);
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Currencies belong to a company: use company('1000') first.");
		}

		return code;
	}
}

function currency(result: ProcessXmlResult): XmlReader {
	return currencyElement(result.reader(), localName(result.root));
}
