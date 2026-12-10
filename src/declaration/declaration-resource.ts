import { ResultReader } from '../command-query/result-reader.js';
import { CompanyError } from '../company-error.js';
import { toMoment } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import { element, type XmlContent } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	DeclarationError,
	type DeclarationSummary,
	declarationMessagesFromXml,
	declarationSummaryFromXml,
	standaloneDocument,
} from './declaration.js';

/** Filters and page of `list()` and `listForOrganisation()`. */
export interface DeclarationListOptions {
	/** Number of returns to skip; default 0. */
	readonly offset?: number | undefined;
	/** Default 100. */
	readonly limit?: number | undefined;
	/** Only the returns of this year. */
	readonly year?: number | undefined;
	/**
	 * Only the returns created or changed at or after this moment: a `Date`, or `yyyy-mm-ddThh:mm:ss` with `Z` or an
	 * offset (Twinfield reads a time without one as UTC).
	 */
	readonly modifiedSince?: Date | string | undefined;
}

/** `xs:dateTime` needs the seconds, which `toMoment()` leaves optional. */
const WITH_SECONDS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

/**
 * VAT, ICT and tax group returns (`declarations.asmx`): list them, download them as XBRL or XML, get the payment
 * reference, and set their status.
 *
 * ```ts
 * const declarations = twinfield.company('1000').declarations;
 *
 * for (const declaration of await declarations.list({ year: 2026 })) {
 *   if (declaration.type === DeclarationType.VatTurnover) {
 *     await writeFile(`${declaration.id}.xbrl`, await declarations.vatReturnXbrl(declaration.id));
 *   }
 * }
 * ```
 *
 * Every request needs a company in the header, also the ones for the whole organisation (`allForOrganisation()`,
 * `listForOrganisation()`). Twinfield refusals are thrown as `DeclarationError`; an unknown document ID as
 * `ClassicServiceFaultError`.
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/declarations/
 */
export class DeclarationResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** All returns of the company, by ID (oldest first). An unknown company code gives an empty list. */
	async all(signal?: AbortSignal): Promise<DeclarationSummary[]> {
		return this.#summaries('GetAllSummaries', [element('companyCode', this.#companyCode())], signal);
	}

	/** All returns of every company of the organisation the user has access to (`*`), by ID. */
	async allForOrganisation(signal?: AbortSignal): Promise<DeclarationSummary[]> {
		this.#companyCode();

		return this.#summaries('GetAllSummaries', [element('companyCode', '*')], signal);
	}

	/** Number of returns of the company. There is no count for the whole organisation. */
	async count(signal?: AbortSignal): Promise<number> {
		const response = await this.#send('GetNumberOfDeclarations', [element('companyCode', this.#companyCode())], signal);

		return response.int('numberOfVatReturns');
	}

	/**
	 * A page of the company's returns, by ID (oldest first); optionally only those of a year, or those created or
	 * changed since a moment, or both: `list({ year: 2026 })`, `list({ offset: 100, limit: 100 })`.
	 *
	 * @throws RangeError For a negative offset, a limit below 1 or a year below 1.
	 * @throws TypeError For a `modifiedSince` without time zone.
	 */
	async list(options: DeclarationListOptions = {}, signal?: AbortSignal): Promise<DeclarationSummary[]> {
		return this.#range(this.#companyCode(), options, signal);
	}

	/** Like `list()`, for every company of the organisation the user has access to (`*`). */
	async listForOrganisation(options: DeclarationListOptions = {}, signal?: AbortSignal): Promise<DeclarationSummary[]> {
		this.#companyCode();

		return this.#range('*', options, signal);
	}

	/**
	 * A VAT return (`VATTURNOVER`, `YEARLYSUPPLETION`) in XBRL, as sent to the tax authorities: an XML document with
	 * `xbrli:xbrl` as the root.
	 *
	 * @param messageId Twinfield's `isMessageIdRequired`: fill in the MessageReferenceSupplierVAT element. Live, it
	 *   is filled in either way.
	 */
	async vatReturnXbrl(id: number, messageId = false, signal?: AbortSignal): Promise<string> {
		return this.#document('GetVatReturnAsXbrl', id, messageId, signal);
	}

	/** A VAT return in Twinfield's older XML format (`AangifteOmzetbelasting`). */
	async vatReturnXml(id: number, signal?: AbortSignal): Promise<string> {
		return this.#document('GetVatReturnAsXml', id, undefined, signal);
	}

	/**
	 * Payment reference (betalingskenmerk) of a VAT return, e.g. `7222629111601270+`; `null` when Twinfield has
	 * none: live, for every yearly supplementary return and for the oldest VAT return (2010).
	 *
	 * @throws DeclarationError With `InvalidDocumentType` for an ICT return.
	 */
	async vatReturnPaymentReference(id: number, signal?: AbortSignal): Promise<string | null> {
		return this.#paymentReference('GetVatReturnPaymentReference', id, signal);
	}

	/**
	 * An ICT return (`VATICT`) in XBRL.
	 *
	 * @param messageId Twinfield's `isMessageIdRequired`: fill in the MessageReferenceSupplierICT element.
	 */
	async ictReturnXbrl(id: number, messageId = false, signal?: AbortSignal): Promise<string> {
		return this.#document('GetIctReturnAsXbrl', id, messageId, signal);
	}

	/** An ICT return in Twinfield's older XML format (`OpgaafICP`). */
	async ictReturnXml(id: number, signal?: AbortSignal): Promise<string> {
		return this.#document('GetIctReturnAsXml', id, undefined, signal);
	}

	/**
	 * A tax group return (`TAXGROUP`, `TXGRPYRSP`) in XBRL.
	 *
	 * @param messageId Twinfield's `isMessageIdRequired`: fill in the MessageReferenceSupplierVAT element.
	 */
	async taxGroupVatReturnXbrl(id: number, messageId = false, signal?: AbortSignal): Promise<string> {
		return this.#document('GetTaxGroupVatReturnAsXbrl', id, messageId, signal);
	}

	/** A tax group return in Twinfield's older XML format (`AangifteOmzetbelasting`). */
	async taxGroupVatReturnXml(id: number, signal?: AbortSignal): Promise<string> {
		return this.#document('GetTaxGroupVatReturnAsXml', id, undefined, signal);
	}

	/**
	 * Payment reference of a tax group return (`TAXGROUP`); `null` when Twinfield has none.
	 *
	 * @throws DeclarationError With `InvalidDocumentType` for a yearly supplementary tax group return (`TXGRPYRSP`).
	 */
	async taxGroupVatReturnPaymentReference(id: number, signal?: AbortSignal): Promise<string | null> {
		return this.#paymentReference('GetTaxGroupVatReturnPaymentReference', id, signal);
	}

	/**
	 * Marks the return as sent to the tax authorities.
	 *
	 * @throws DeclarationError With a `DeclarationStatusMessage` code, e.g. when the status can't change.
	 */
	async setToSent(id: number, signal?: AbortSignal): Promise<void> {
		await this.#send('SetToSent', [element('documentId', documentId(id))], signal);
	}

	/** Marks the return as approved by the tax authorities. @throws DeclarationError */
	async setToApproved(id: number, signal?: AbortSignal): Promise<void> {
		await this.#send('SetToApproved', [element('documentId', documentId(id))], signal);
	}

	/**
	 * Marks the return as rejected by the tax authorities.
	 *
	 * @param reason Why it was rejected. The WSDL allows leaving it out, the documentation calls it mandatory; the
	 *   SDK requires it.
	 * @throws DeclarationError With a `DeclarationStatusMessage` code.
	 */
	async setToRejected(id: number, reason: string, signal?: AbortSignal): Promise<void> {
		if (reason.trim() === '') {
			throw new TypeError('Give the reason why the return is rejected.');
		}

		await this.#send('SetToRejected', [element('documentId', documentId(id)), element('reason', reason)], signal);
	}

	/** One of the four GetRangeOfSummaries operations, by the filters given. */
	async #range(
		companyCode: string,
		options: DeclarationListOptions,
		signal: AbortSignal | undefined,
	): Promise<DeclarationSummary[]> {
		const { offset = 0, limit = 100, year, modifiedSince } = options;

		if (!Number.isSafeInteger(offset) || offset < 0) {
			throw new RangeError(`Offset must be 0 or more, ${offset} given.`);
		}

		if (!Number.isSafeInteger(limit) || limit < 1) {
			throw new RangeError(`Limit must be 1 or more, ${limit} given.`);
		}

		if (year !== undefined && (!Number.isSafeInteger(year) || year < 1)) {
			throw new RangeError(`Year ${year} is not a valid year.`);
		}

		const moment = modifiedSince === undefined ? undefined : toMoment(modifiedSince, 'Modified since');

		if (moment !== undefined && !WITH_SECONDS.test(moment)) {
			throw new TypeError(
				`Modified since must be a Date or yyyy-mm-ddThh:mm:ss with Z or an offset, "${moment}" given.`,
			);
		}

		const operation =
			'GetRangeOfSummaries' +
			(year === undefined ? '' : 'ByDeclarationYear') +
			(moment === undefined ? '' : year === undefined ? 'SinceModified' : 'AndSinceModified');

		return this.#summaries(
			operation,
			[
				element('companyCode', companyCode),
				year === undefined ? undefined : element('declarationYear', String(year)),
				element('startIndex', String(offset)),
				element('count', String(limit)),
				moment === undefined ? undefined : element('modifiedSince', moment),
			],
			signal,
		);
	}

	async #summaries(
		operation: string,
		content: XmlContent[],
		signal: AbortSignal | undefined,
	): Promise<DeclarationSummary[]> {
		const response = await this.#send(operation, content, signal);
		const organisation = await this.#twinfield.organisation(signal);

		return response
			.list('vatReturn', 'DeclarationSummary')
			.map((item) => declarationSummaryFromXml(item, organisation));
	}

	async #document(
		operation: string,
		id: number,
		messageId: boolean | undefined,
		signal: AbortSignal | undefined,
	): Promise<string> {
		const content = [
			element('documentId', documentId(id)),
			messageId === undefined ? undefined : element('isMessageIdRequired', String(messageId)),
		];
		const xml = await this.#sendXml(operation, content, signal);

		return standaloneDocument(xml, `${operation}Response`);
	}

	async #paymentReference(operation: string, id: number, signal: AbortSignal | undefined): Promise<string | null> {
		// The element is always there; it is empty when the return has no payment reference.
		const response = await this.#send(operation, [element('documentId', documentId(id))], signal);

		return response.nullableString('paymentReference');
	}

	async #send(operation: string, content: XmlContent[], signal: AbortSignal | undefined): Promise<ResultReader> {
		return (await this.#exchange(operation, content, signal)).response;
	}

	async #sendXml(operation: string, content: XmlContent[], signal: AbortSignal | undefined): Promise<string> {
		return (await this.#exchange(operation, content, signal)).xml;
	}

	/**
	 * Sends the operation and returns the `<Operation>Response` element, after throwing the error messages in
	 * `<Operation>Result`.
	 */
	async #exchange(
		operation: string,
		content: XmlContent[],
		signal: AbortSignal | undefined,
	): Promise<{ response: ResultReader; xml: string }> {
		const expected = `${operation}Response`;
		const payload = await this.#twinfield.call(
			'declarations',
			`http://www.twinfield.com/${operation}`,
			element(operation, ...content),
			signal,
		);

		if (payload.name !== expected) {
			throw new UnexpectedResponseError(`Expected <${expected}>, got <${payload.name}>.`);
		}

		const response = ResultReader.fromSoapPayload(payload);
		const errors = declarationMessagesFromXml(response, operation).filter((message) => message.type === 'Error');

		if (errors.length > 0) {
			throw new DeclarationError(operation, errors);
		}

		return { response, xml: payload.xml };
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Declarations need a company in the request header: use company('1000') first.");
		}

		return code;
	}
}

function documentId(id: number): string {
	if (!Number.isSafeInteger(id) || id < 1) {
		throw new RangeError(`Document ID ${id} is not valid.`);
	}

	return String(id);
}
