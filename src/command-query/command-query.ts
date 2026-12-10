import { SOAP_NAMESPACE, TWINFIELD_NAMESPACE } from '../soap/envelope.js';
import { escapeXml } from '../soap/xml.js';

/**
 * An explicitly empty field: sent as `<a:Iban i:nil="true"/>`. Use it for fields the WSDL marks as required but
 * nillable (no `minOccurs="0"`): the WCF service refuses a request where such a field is left out. `undefined` and
 * `null` leave a field out.
 */
export const Nil: unique symbol = Symbol('Nil');

/**
 * The value of a Command & Query field: text, a whole number, a boolean, {@link Nil}, or an object with its own
 * fields. Write dates as `yyyy-mm-ddThh:mm:ss`. `undefined` and `null` leave the field out.
 */
export type CommandQueryValue = string | number | boolean | typeof Nil | CommandQueryFields | null | undefined;

/**
 * The fields of a query or command, by name. Give them in the order of the service's WSDL (usually alphabetical):
 * the WCF services do not accept fields in another order.
 */
export interface CommandQueryFields {
	readonly [name: string]: CommandQueryValue;
}

/**
 * A query or command of a Command & Query web service, e.g. `GetPeriods` of the PeriodService:
 * `{ type: 'GetPeriods', fields: { Year: 2026 } }`.
 *
 * @see https://developers.twinfield.com/documentation/api/types/command-and-query-webservices
 */
export interface CommandQuery {
	readonly type: string;
	readonly fields?: CommandQueryFields | undefined;
}

export const XSI_NAMESPACE = 'http://www.w3.org/2001/XMLSchema-instance';
const SHARED_NAMESPACE = 'http://schemas.datacontract.org/2004/07/Twinfield.WebServices.Shared';

/** The namespace of the service's data contracts, e.g. `…/Twinfield.WebServices.PeriodService`. */
export function serviceNamespace(service: string): string {
	return `http://schemas.datacontract.org/2004/07/Twinfield.WebServices.${service}`;
}

/** `SOAPAction` of a query (`…/PeriodService/Query`) or command (`…/PeriodService/Process`), quoted as WCF sends it. */
export function commandQueryAction(service: string, kind: 'Query' | 'Command'): string {
	return `"${TWINFIELD_NAMESPACE}${service}/${kind === 'Query' ? 'Query' : 'Process'}"`;
}

/**
 * The SOAP envelope of a Command & Query web service (WCF, `*.svc`):
 *
 * ```xml
 * <s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
 *   <s:Header>
 *     <Authentication xmlns="http://www.twinfield.com/" xmlns:h="…/Twinfield.WebServices.Shared">
 *       <h:AccessToken>…</h:AccessToken><h:CompanyCode>1000</h:CompanyCode>
 *     </Authentication>
 *   </s:Header>
 *   <s:Body>
 *     <Query xmlns="http://www.twinfield.com/" xmlns:i="…XMLSchema-instance" xmlns:a="…/Twinfield.WebServices.PeriodService"
 *            i:type="a:GetPeriods"><a:Year>2021</a:Year></Query>
 *   </s:Body>
 * </s:Envelope>
 * ```
 *
 * @throws TypeError For an empty service, type or field name, or an unsupported value.
 */
export function buildCommandQueryEnvelope(
	service: string,
	kind: 'Query' | 'Command',
	message: CommandQuery,
	authentication: { accessToken: string; companyCode: string },
): string {
	if (service === '' || message.type === '') {
		throw new TypeError(`The service and the ${kind.toLowerCase()} type must not be empty.`);
	}

	return (
		'<?xml version="1.0" encoding="UTF-8"?>' +
		`<s:Envelope xmlns:s="${SOAP_NAMESPACE}"><s:Header>` +
		`<Authentication xmlns="${TWINFIELD_NAMESPACE}" xmlns:h="${SHARED_NAMESPACE}">` +
		`<h:AccessToken>${escapeXml(authentication.accessToken)}</h:AccessToken>` +
		`<h:CompanyCode>${escapeXml(authentication.companyCode)}</h:CompanyCode>` +
		'</Authentication></s:Header><s:Body>' +
		`<${kind} xmlns="${TWINFIELD_NAMESPACE}" xmlns:i="${XSI_NAMESPACE}" xmlns:a="${serviceNamespace(service)}" ` +
		`i:type="a:${escapeXml(message.type)}">${fieldsXml(message.fields ?? {})}</${kind}>` +
		'</s:Body></s:Envelope>'
	);
}

function fieldsXml(fields: CommandQueryFields): string {
	return Object.entries(fields)
		.map(([name, value]) => {
			if (name === '' || !/^[A-Za-z_][\w.-]*$/.test(name)) {
				throw new TypeError(`Command & Query field name "${name}" is not a valid element name.`);
			}

			if (value === undefined || value === null) {
				return '';
			}

			if (value === Nil) {
				return `<a:${name} i:nil="true"/>`;
			}

			if (typeof value === 'object') {
				return `<a:${name}>${fieldsXml(value)}</a:${name}>`;
			}

			if (typeof value === 'number' && !Number.isSafeInteger(value)) {
				throw new TypeError(
					`Command & Query field "${name}" is ${value}: give whole numbers as number and decimals as string.`,
				);
			}

			return `<a:${name}>${escapeXml(String(value), `<${name}>`)}</a:${name}>`;
		})
		.join('');
}
