import { ResultReader } from '../command-query/result-reader.js';
import { CompanyError } from '../company-error.js';
import type { DimensionTypeCode } from '../dimension-type/dimension-type.js';
import { UnexpectedResponseError } from '../errors.js';
import { localName } from '../process-xml/xml-node.js';
import { element } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	auditTrailEventFromJson,
	type MatchInput,
	type MatchingAuditTrailEvent,
	MatchingError,
	MatchNotFoundError,
	matchXml,
	undoMatchMessageFromXml,
} from './matching.js';

const AUDIT_TRAIL = '/organisations/{organisationId}/companies/{companyId}/bookkeeping/audittrails/matching';
const MAX_LIMIT = 200;
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Match existing transaction lines with each other (afletteren), e.g. a sales invoice and its payment, and undo a
 * match.
 *
 * ```ts
 * const matching = twinfield.company('1000').matching;
 *
 * await matching.match({
 *   matchCode: MatchCode.Customers,
 *   matchDate: '2026-11-10',
 *   lines: [
 *     { dayBook: 'KAS', number: 202600014, line: 2 },
 *     { dayBook: 'VRK', number: 202600070, line: 1, matchValue: '119.00' },
 *   ],
 * });
 * await matching.undo('DEB', '1000', 12);
 * ```
 *
 * Matching is a request on the XML web services (`<match>`), undoing one is UndoMatch on `matching.asmx`. The match
 * number for `undo()` is in browse data (`fin.trs.line.matchnumber`) and in the audit trail, which is on the REST API.
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/matching/
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/undo-match/
 */
export class MatchingResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Matches the lines of the set, in the company of the client.
	 *
	 * @throws TypeError For an invalid set, e.g. one with fewer than two lines.
	 * @throws ProcessXmlError When Twinfield refuses it, e.g. for a line that is already matched.
	 */
	async match(input: MatchInput, signal?: AbortSignal): Promise<void> {
		const company = await this.#twinfield.companyReference(signal);
		const response = await this.#twinfield.processXml(matchXml(input, company), signal);

		if (localName(response.root) !== 'match') {
			throw new UnexpectedResponseError(`Expected a <match> response, got <${localName(response.root)}>.`);
		}
	}

	/**
	 * Undoes match set `matchNumber` of a dimension, e.g. customer 1000.
	 *
	 * @param dimensionType E.g. `DEB` for a customer; see `matchCodeDimensionType()`.
	 * @param dimension Code of the customer, supplier, project or account.
	 * @throws MatchNotFoundError When the dimension has no match set with this number.
	 * @throws MatchingError E.g. `DimensionNotFoundByType` for an unknown dimension.
	 */
	async undo(
		dimensionType: DimensionTypeCode,
		dimension: string,
		matchNumber: number,
		signal?: AbortSignal,
	): Promise<void> {
		if (dimensionType === '' || dimension === '') {
			throw new TypeError('Dimension type and dimension must not be empty.');
		}

		if (!Number.isInteger(matchNumber) || matchNumber < 1) {
			throw new RangeError(`Match number must be 1 or more, ${matchNumber} given.`);
		}

		const office = this.#twinfield.companyCode;

		if (office === undefined) {
			throw new CompanyError("Matching needs a company: use company('1000') first.");
		}

		const payload = await this.#twinfield.call(
			'matching',
			'http://www.twinfield.com/UndoMatch',
			element(
				'UndoMatch',
				element('office', office),
				element('dimensionType', dimensionType),
				element('dimension', dimension),
				element('matchNumber', matchNumber),
			),
			signal,
		);

		if (payload.name !== 'UndoMatchResponse') {
			throw new UnexpectedResponseError(`Expected <UndoMatchResponse>, got <${payload.name}>.`);
		}

		const errors = ResultReader.fromSoapPayload(payload)
			.list('UndoMatchResult', 'MessageOfUndoSetByTypeResult')
			.map(undoMatchMessageFromXml)
			.filter((message) => message.type === 'Error');

		if (errors.length === 0) {
			return;
		}

		throw errors[0]?.code === 'MatchNotFound' ? new MatchNotFoundError(errors) : new MatchingError(errors);
	}

	/**
	 * One page of the matching audit trail (REST API): matches logged on or after `since`, oldest first. Scope
	 * `readBookkeepingMatches`.
	 *
	 * `since` is inclusive, so the next page starts at the `logTimestamp` of the last event and repeats it:
	 * {@link auditTrailSince} pages through the trail for you and skips those.
	 *
	 * @param since A `Date`, or `yyyy-mm-ddThh:mm:ss` with `Z` or an offset.
	 * @param limit 1 to 200; default 200.
	 * @see https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Bookkeeping32Audit32Trails
	 */
	async auditTrail(since: Date | string, limit = MAX_LIMIT, signal?: AbortSignal): Promise<MatchingAuditTrailEvent[]> {
		if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
			throw new RangeError(`Limit must be 1 to ${MAX_LIMIT}, ${limit} given.`);
		}

		const moment = since instanceof Date ? since.toISOString() : since;

		if (!MOMENT.test(moment)) {
			throw new TypeError(`Since must be a Date or yyyy-mm-ddThh:mm:ss with Z or an offset, "${moment}" given.`);
		}

		const json = (await this.#twinfield.rest('GET', AUDIT_TRAIL, { query: { since: moment, limit }, signal })).json();
		const company = await this.#twinfield.companyReference(signal);

		return json.list('items').map((event) => auditTrailEventFromJson(event, company));
	}

	/**
	 * All matches logged on or after `since`, over all pages, each event once.
	 *
	 * ```ts
	 * for await (const event of company.matching.auditTrailSince('2026-11-01T00:00:00Z')) {
	 *   console.log(event.matchNumber, event.dimensionCode);
	 * }
	 * ```
	 */
	async *auditTrailSince(since: Date | string, signal?: AbortSignal): AsyncGenerator<MatchingAuditTrailEvent> {
		let from = since;
		let seen = new Set<string>();

		while (true) {
			const events = await this.auditTrail(from, MAX_LIMIT, signal);
			const fresh = events.filter((event) => !seen.has(event.eventId));

			yield* fresh;

			const last = events.at(-1);

			if (events.length < MAX_LIMIT || fresh.length === 0 || last === undefined) {
				return;
			}

			from = last.logTimestamp;
			seen = new Set(events.filter((event) => event.logTimestamp === from).map((event) => event.eventId));
		}
	}
}
