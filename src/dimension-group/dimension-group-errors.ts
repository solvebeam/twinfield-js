import { TwinfieldError } from '../errors.js';

/** The dimension group does not exist in the company (or is deleted). */
export class DimensionGroupNotFoundError extends TwinfieldError {
	override name = 'DimensionGroupNotFoundError';

	readonly dimensionGroupCode: string;

	constructor(dimensionGroupCode: string, options?: ErrorOptions) {
		super(`Dimension group ${dimensionGroupCode} not found.`, options);
		this.dimensionGroupCode = dimensionGroupCode;
	}
}

/** `create()` was called for a code that already exists. Use `update()` or `save()` to change it. */
export class DimensionGroupAlreadyExistsError extends TwinfieldError {
	override name = 'DimensionGroupAlreadyExistsError';

	readonly dimensionGroupCode: string;

	constructor(dimensionGroupCode: string, options?: ErrorOptions) {
		super(`Dimension group ${dimensionGroupCode} already exists.`, options);
		this.dimensionGroupCode = dimensionGroupCode;
	}
}
