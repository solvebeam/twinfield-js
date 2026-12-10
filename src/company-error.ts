import { TwinfieldError } from './errors.js';

/**
 * The company of a client cannot be used: the client has no company where one is needed, the company belongs to
 * another organisation than the access token, or the user has no access to it.
 */
export class CompanyError extends TwinfieldError {
	override name = 'CompanyError';
}

/**
 * The company code of the client.
 *
 * @param need Why, e.g. `Rates belong to a company`; the message adds `: use company('1000') first.`
 * @throws CompanyError When the client has no company.
 */
export function requireCompanyCode(twinfield: { readonly companyCode: string | undefined }, need: string): string {
	const code = twinfield.companyCode;

	if (code === undefined) {
		throw new CompanyError(`${need}: use company('1000') first.`);
	}

	return code;
}
