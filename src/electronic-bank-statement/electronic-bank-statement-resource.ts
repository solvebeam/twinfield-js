import type { CommandQueryFields } from '../command-query/command-query.js';
import { CompanyError } from '../company-error.js';
import { parseIsoDate, toDateTime } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import { ProcessXmlError, type ProcessXmlMessage, type ProcessXmlResult } from '../process-xml/process-xml.js';
import { localName, type XmlNode } from '../process-xml/xml-node.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { elementWithAttributes } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { type BankStatement, bankStatementFromResult } from './bank-statement.js';
import {
	type ElectronicBankStatement,
	type ElectronicBankStatementImport,
	type ElectronicBankStatementInput,
	electronicBankStatementFromXml,
	electronicBankStatementXml,
} from './electronic-bank-statement.js';

/** Options for reading statements. */
export interface BankStatementListOptions {
	/**
	 * Also give statements that are already posted. Default `true` (Twinfield's own default is `false`), since
	 * automatically processed statements are posted right away.
	 */
	readonly includePosted?: boolean | undefined;
}

/** Options for importing statements. */
export interface ElectronicBankStatementImportOptions {
	/** Also import a statement Twinfield already has (`importduplicate="1"`). */
	readonly importDuplicate?: boolean | undefined;
}

/**
 * The electronic bank statements of the company: import them as the bank reports them and let Twinfield allocate
 * the lines (ProcessXml), and read them back, also the ones Twinfield downloaded itself (BankStatementService).
 *
 * ```ts
 * const statements = twinfield.company('1000').electronicBankStatements;
 *
 * const statement = await statements.create({
 *   iban: 'NL91ABNA0417164300',
 *   date: '2026-11-09',
 *   lines: [{ debitCredit: 'credit', value: '151.00', description: 'Invoice 2026-0042' }],
 * });
 * console.log(statement.lines[0]?.dimensions[1]?.code);
 *
 * for (const { bankBook, number, lines } of await statements.list('2026-11-01', '2026-11-30')) {
 *   console.log(bankBook, number, lines.length);
 * }
 * ```
 *
 * A statement cannot be changed after it is created, so there is no update or delete.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/electronic-bank-statements/
 * @see https://developers.twinfield.com/documentation/api/request-data/electronic-bank-statements/
 */
export class ElectronicBankStatementResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Statements dated from `from` to `to` (`yyyy-mm-dd`, both included), with their lines and allocations, in the
	 * order of Twinfield. Twinfield has no paging: ask for a month or less at a time.
	 *
	 * @throws TypeError For an invalid date, or a from date after the to date.
	 */
	async list(
		from: string,
		to: string,
		options: BankStatementListOptions = {},
		signal?: AbortSignal,
	): Promise<BankStatement[]> {
		for (const date of [from, to]) {
			if (parseIsoDate(date) === undefined) {
				throw new TypeError(`"${date}" is not a date: yyyy-mm-dd.`);
			}
		}

		checkPeriod(from, to);

		// Field order follows the WSDL. Statements are dated at midnight, and Twinfield compares literally.
		return this.#query(
			'GetBankStatements',
			{
				IncludePostedStatements: options.includePosted ?? true,
				StatementDateFrom: `${from}T00:00:00`,
				StatementDateTo: `${to}T00:00:00`,
			},
			signal,
		);
	}

	/**
	 * Statements created (imported into Twinfield) from `from` to `to`, e.g. to pick up new statements since the last
	 * run. Dates are `yyyy-mm-dd` (midnight) or `yyyy-mm-ddThh:mm:ss`; leave one out for an open period. The order is
	 * not by date.
	 *
	 * @throws TypeError Without dates, for an invalid date, or a from date after the to date.
	 */
	async listByCreationDate(
		period: { readonly from?: string | undefined; readonly to?: string | undefined },
		options: BankStatementListOptions = {},
		signal?: AbortSignal,
	): Promise<BankStatement[]> {
		if (period.from === undefined && period.to === undefined) {
			throw new TypeError('Give a from date, a to date or both.');
		}

		const from = period.from === undefined ? null : toDateTime(period.from, 'From date');
		const to = period.to === undefined ? null : toDateTime(period.to, 'To date');

		if (from !== null && to !== null) {
			checkPeriod(from, to);
		}

		return this.#query(
			'GetBankStatementsByCreationDate',
			{ CreationDateFrom: from, CreationDateTo: to, IncludePostedStatements: options.includePosted ?? true },
			signal,
		);
	}

	/**
	 * Imports one statement.
	 *
	 * @throws ProcessXmlError When Twinfield refuses it, e.g. for an unknown IBAN.
	 * @throws TypeError For an invalid input.
	 */
	async create(
		input: ElectronicBankStatementInput,
		options: ElectronicBankStatementImportOptions = {},
		signal?: AbortSignal,
	): Promise<ElectronicBankStatement> {
		const [created] = await this.#import([input], options, signal, false);

		if (created?.status !== 'created') {
			// #import() throws for a refused single statement; this keeps the types honest.
			throw new UnexpectedResponseError('Twinfield did not import the bank statement.');
		}

		return created.statement;
	}

	/**
	 * Imports several statements in one request. Twinfield imports the valid ones, so this does not throw when some
	 * fail: check the `status` of each result, in the order of the inputs.
	 *
	 * @throws TypeError For an invalid input; then nothing is sent.
	 */
	async createMany(
		inputs: readonly ElectronicBankStatementInput[],
		options: ElectronicBankStatementImportOptions = {},
		signal?: AbortSignal,
	): Promise<ElectronicBankStatementImport[]> {
		return inputs.length === 0 ? [] : this.#import(inputs, options, signal, true);
	}

	async #import(
		inputs: readonly ElectronicBankStatementInput[],
		options: ElectronicBankStatementImportOptions,
		signal: AbortSignal | undefined,
		keepFailures: boolean,
	): Promise<ElectronicBankStatementImport[]> {
		const company = await this.#twinfield.companyReference(signal);
		const request = elementWithAttributes(
			'statements',
			{ importduplicate: options.importDuplicate === true ? '1' : '0' },
			inputs.map((input) => electronicBankStatementXml(input, company.code)),
		);
		let result: ProcessXmlResult;

		try {
			result = await this.#twinfield.processXml(request, signal);
		} catch (error) {
			if (!keepFailures || !(error instanceof ProcessXmlError)) {
				throw error;
			}

			// Some statements may have been imported; the result says which.
			result = error.result;
		}

		const root = result.reader();

		if (localName(root.node) !== 'statements') {
			throw new UnexpectedResponseError(`Expected a <statements> response, got <${localName(root.node)}>.`);
		}

		const statements = root.list('statement');

		if (statements.length !== inputs.length) {
			throw new UnexpectedResponseError(`Sent ${inputs.length} bank statements, got ${statements.length} back.`);
		}

		const messages = result.messages();

		return statements.map((statement, index) => importResult(statement, index, inputs, messages, company));
	}

	async #query(type: string, fields: CommandQueryFields, signal: AbortSignal | undefined): Promise<BankStatement[]> {
		if (this.#twinfield.companyCode === undefined) {
			throw new CompanyError("Command & Query web services need a company: use company('1000') first.");
		}

		const result = await this.#twinfield.query(
			'BankStatementService',
			{ type, fields },
			'GetBankStatementsResult',
			signal,
		);
		const company = await this.#twinfield.companyReference(signal);

		return result
			.list('BankStatements', 'BankStatement')
			.map((statement) => bankStatementFromResult(statement, company));
	}
}

function importResult(
	statement: XmlReader,
	index: number,
	inputs: readonly ElectronicBankStatementInput[],
	messages: readonly ProcessXmlMessage[],
	company: Parameters<typeof electronicBankStatementFromXml>[1],
): ElectronicBankStatementImport {
	const nodes = descendants(statement.node);
	const own = messages.filter((message) => nodes.has(message.node));
	const errors = own.filter((message) => message.type === 'error');
	const warnings = own.filter((message) => message.type === 'warning');
	const input = inputs[index] as ElectronicBankStatementInput;
	const status = statement.attribute('result');

	switch (status) {
		case '1':
			return {
				status: 'created',
				index,
				input,
				statement: electronicBankStatementFromXml(statement, company),
				warnings,
			};
		case '0':
			return { status: 'failed', index, input, errors, warnings };
		default:
			throw new UnexpectedResponseError(`${statement.path}/@result is "${status}", expected 1 or 0.`);
	}
}

/** The node and all elements in it. */
function descendants(node: XmlNode, found = new Set<XmlNode>()): Set<XmlNode> {
	found.add(node);

	for (const child of node.children) {
		if (typeof child !== 'string') {
			descendants(child, found);
		}
	}

	return found;
}

/**
 * Twinfield gives an empty list when from is after to; refuse it so a mistake does not look like a period without
 * statements. ISO dates and times compare as strings.
 */
function checkPeriod(from: string, to: string): void {
	if (from > to) {
		throw new TypeError(`From date ${from} is after to date ${to}.`);
	}
}
