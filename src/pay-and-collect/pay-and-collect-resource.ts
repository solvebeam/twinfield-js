import { ResultReader } from '../command-query/result-reader.js';
import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import { element, type XmlContent } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	type CreatedPayRun,
	createRunRequestXml,
	messagesFromXml,
	newSummariesXml,
	PayAndCollectError,
	type PayAndCollectMessage,
	type PayRun,
	type PayRunFiles,
	type PayRunInput,
	type PayRunModification,
	type PayRunOverview,
	type PayRunVersion,
	payRunFromXml,
	payRunOverviewFromXml,
	settingsXml,
	versionFromXml,
} from './pay-and-collect.js';

/** The run to change: its pay type and ID, e.g. a {@link PayRun} or {@link PayRunOverview}. */
export type PayRunKey = Pick<PayRunOverview, 'payType' | 'id'> & { readonly version?: PayRunVersionInput | undefined };

/** The version a step needs: a {@link PayRunVersion}, or `touched` and `modified` you kept yourself. */
export type PayRunVersionInput = Pick<PayRunVersion, 'touched' | 'modified'>;

/**
 * Payment runs (paying suppliers) and direct debit runs (collecting from customers), and their SEPA files.
 *
 * ```ts
 * const payAndCollect = twinfield.company('1000').payAndCollect;
 *
 * const { run } = await payAndCollect.create({ payType: 'SEPANLCT', payDate: '2026-11-12', period: '2026/11' });
 * let version = await payAndCollect.modify(run, { summaries: [{ id: 3, included: false }] });
 * version = await payAndCollect.authorise(run, version);
 * version = await payAndCollect.post(run, version);
 * const files = await payAndCollect.createFiles(run, version);
 * await payAndCollect.finish(run, files.version);
 * ```
 *
 * Every step that changes a run needs its version (`touched` and `modified`) and returns the new one; without a
 * version, the version the run was read with is used. Posting and creating files can't be undone: `finish()` deletes
 * a run only before it is posted.
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/pay-and-collect/
 */
export class PayAndCollectResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** The pay runs of the company, without their summaries (`GetRuns`). */
	async list(signal?: AbortSignal): Promise<PayRunOverview[]> {
		const response = await this.#send('GetRuns', [element('office', this.#office())], signal);
		const company = await this.#twinfield.companyReference(signal);

		// Left out or empty when the company has no runs.
		if (response.nullableChild('GetRunsResult') === null) {
			return [];
		}

		return response.list('GetRunsResult', 'PayOverview').map((run) => payRunOverviewFromXml(run, company));
	}

	/**
	 * A pay run with its summaries and invoices (`GetRunInfo`).
	 *
	 * @param payType E.g. `SEPANLCT`.
	 */
	async get(payType: string, id: number, signal?: AbortSignal): Promise<PayRun> {
		if (payType === '') {
			throw new TypeError('Pay type must not be empty.');
		}

		if (!Number.isInteger(id) || id < 1) {
			throw new RangeError(`Pay run ID must be 1 or more, ${id} given.`);
		}

		const response = await this.#send(
			'GetRunInfo',
			[element('office', this.#office()), element('payType', payType), element('runId', id)],
			signal,
		);

		return payRunFromXml(response.child('GetRunInfoResult'), await this.#twinfield.companyReference(signal));
	}

	/**
	 * Creates a pay run and selects the open invoices (`CreateRun2`).
	 *
	 * @throws PayAndCollectError E.g. when no invoices were selected, or a setting differs from the pay type.
	 */
	async create(input: PayRunInput, signal?: AbortSignal): Promise<CreatedPayRun> {
		const response = await this.#send(
			'CreateRun2',
			[createRunRequestXml('createRunRequest', input, this.#office())],
			signal,
		);
		const messages = messagesOrError(response, 'CreateRun2', 'MessageOfCreateRunResult');

		return { run: payRunFromXml(response.child('payRun'), await this.#twinfield.companyReference(signal)), messages };
	}

	/**
	 * Starts creating a large pay run (`CreateRunAsync`). The run is ready when `list()` or `get()` shows status
	 * `Done` in phase `Select`.
	 *
	 * @returns Warnings and informational messages.
	 */
	async createAsync(input: PayRunInput, signal?: AbortSignal): Promise<PayAndCollectMessage[]> {
		const response = await this.#send(
			'CreateRunAsync',
			[createRunRequestXml('createRunAsyncRequest', input, this.#office())],
			signal,
		);

		return messagesOrError(response, 'CreateRunAsync', 'MessageOfCreateRunResult');
	}

	/**
	 * Excludes summaries or invoices, or changes amounts (`Modify`). Only in phase `Select` (status `Done`, with
	 * selected transactions) or `Manipulate`. Sends every summary and detail of the run, with the current values for
	 * what the modification leaves out.
	 *
	 * @throws RangeError For an unknown summary or detail, or an amount that is not allowed.
	 */
	async modify(
		run: PayRun,
		modification: PayRunModification,
		version?: PayRunVersionInput,
		signal?: AbortSignal,
	): Promise<PayRunVersion> {
		const summaries = newSummariesXml(run, modification);
		const response = await this.#step('Modify', 'payType', run, version, [summaries], signal);

		return newVersion(response, 'Modify', 'MessageOfModifyResult');
	}

	/**
	 * Authorises the run (`Authorize`): after this, its data can't be changed. Only up to phase `Manipulate`, with
	 * status `Done`.
	 */
	async authorise(run: PayRunKey, version?: PayRunVersionInput, signal?: AbortSignal): Promise<PayRunVersion> {
		const response = await this.#step('Authorize', 'payType', run, version, [], signal);

		return newVersion(response, 'Authorize', 'MessageOfAuthoriseResult');
	}

	/**
	 * Posts the summaries to the in-transfer ledger and matches them with the invoices (`Post`). Can't be undone. Only
	 * after `authorise()`, or again after a post with errors.
	 */
	async post(run: PayRunKey, version?: PayRunVersionInput, signal?: AbortSignal): Promise<PayRunVersion> {
		const response = await this.#step('Post', 'payType', run, version, [], signal);

		return newVersion(response, 'Post', 'MessageOfPostResult');
	}

	/**
	 * Starts posting a large run (`PostAsync`). Read the run with `get()` for the result: the returned version may
	 * already be outdated.
	 */
	async postAsync(run: PayRunKey, version?: PayRunVersionInput, signal?: AbortSignal): Promise<PayRunVersion> {
		const response = await this.#step('PostAsync', 'payType', run, version, [], signal);

		return newVersion(response, 'PostAsync', 'MessageOfPostResult');
	}

	/**
	 * Creates the payment file(s) of a posted run (`CreateFiles`). Twinfield creates more files when the bank limits
	 * the number of transactions per file.
	 *
	 * @param exportSettings Optional settings of the file format, by name.
	 */
	async createFiles(
		run: PayRunKey,
		version?: PayRunVersionInput,
		exportSettings: Readonly<Record<string, string>> = {},
		signal?: AbortSignal,
	): Promise<PayRunFiles> {
		const settings = settingsXml('exportSettings', exportSettings);
		const response = await this.#step('CreateFiles', 'payType', run, version, [settings], signal);
		const filesVersion = newVersion(response, 'CreateFiles', 'MessageOfCreateFilesResult');

		// minOccurs="0": left out when no file was created.
		const files =
			response.nullableChild('payFiles') === null ? [] : response.list('payFiles', 'base64Binary').map(decodeFile);

		return { files, version: filesVersion };
	}

	/**
	 * Deletes a run that is not posted yet, or ends a run after its files were created (`Finish`). All run data is
	 * removed from Twinfield.
	 *
	 * @returns Warnings and informational messages.
	 */
	async finish(run: PayRunKey, version?: PayRunVersionInput, signal?: AbortSignal): Promise<PayAndCollectMessage[]> {
		// Finish calls the pay type payRunCode.
		const response = await this.#step('Finish', 'payRunCode', run, version, [], signal);

		return messagesOrError(response, 'Finish', 'MessageOfFinishResult');
	}

	/** A step on a run: office, pay type, run ID and version, and what the step needs. */
	#step(
		operation: string,
		payTypeName: 'payType' | 'payRunCode',
		run: PayRunKey,
		version: PayRunVersionInput | undefined,
		content: XmlContent[],
		signal: AbortSignal | undefined,
	): Promise<ResultReader> {
		const step = stepVersion(run, version);

		return this.#send(
			operation,
			[
				element('office', this.#office()),
				element(payTypeName, run.payType),
				element('runId', run.id),
				element('touched', step.touched),
				element('modified', step.modified),
				...content,
			],
			signal,
		);
	}

	/** Sends the operation and returns the `<Operation>Response` element. */
	async #send(operation: string, content: XmlContent[], signal: AbortSignal | undefined): Promise<ResultReader> {
		const expected = `${operation}Response`;
		const payload = await this.#twinfield.call(
			'payandcollect',
			`http://www.twinfield.com/${operation}`,
			element(operation, ...content),
			signal,
		);

		if (payload.name !== expected) {
			throw new UnexpectedResponseError(`Expected <${expected}>, got <${payload.name}>.`);
		}

		return ResultReader.fromSoapPayload(payload);
	}

	#office(): string {
		const office = this.#twinfield.companyCode;

		if (office === undefined) {
			throw new CompanyError("Pay & Collect needs a company: use company('1000') first.");
		}

		return office;
	}
}

function stepVersion(run: PayRunKey, version: PayRunVersionInput | undefined): PayRunVersionInput {
	const step = version ?? run.version;

	if (step === undefined) {
		throw new TypeError(`Pay run ${run.id} has no version: pass the version of the last step, or a run you read.`);
	}

	if (!Number.isInteger(step.touched) || step.touched < 0) {
		throw new RangeError(`Touched must be 0 or more, ${step.touched} given.`);
	}

	if (step.modified === '') {
		throw new TypeError('The modified value of a pay run version must not be empty.');
	}

	return step;
}

/** The new `touched` and `modified` of a step, on the response element (not in the messages, as documented). */
function newVersion(response: ResultReader, operation: string, itemName: string): PayRunVersion {
	return versionFromXml(response, 'touched', 'modified', messagesOrError(response, operation, itemName));
}

/**
 * The messages of the `<Operation>Result`, after throwing the errors.
 *
 * @throws PayAndCollectError When there is an error message.
 */
function messagesOrError(response: ResultReader, operation: string, itemName: string): PayAndCollectMessage[] {
	const messages = messagesFromXml(response, `${operation}Result`, itemName);
	const errors = messages.filter((message) => message.type === 'Error');

	if (errors.length > 0) {
		throw new PayAndCollectError(operation, errors);
	}

	return messages;
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function decodeFile(file: ResultReader): Uint8Array {
	const encoded = file.text().replaceAll(/\s/g, '');

	if (encoded === '' || !BASE64.test(encoded)) {
		throw new UnexpectedResponseError(`${file.path} is not a base64 encoded file.`);
	}

	return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
}
