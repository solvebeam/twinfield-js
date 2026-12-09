import { TwinfieldError } from './errors.js';

/**
 * The company of a client cannot be used: the client has no company where one is needed, the company belongs to
 * another organisation than the access token, or the user has no access to it.
 */
export class CompanyError extends TwinfieldError {
	override name = 'CompanyError';
}
