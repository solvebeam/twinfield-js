import { TwinfieldError } from '../errors.js';

/** The company has no budget with this code (BudgetService fault `BudgetNotFound`). */
export class BudgetNotFoundError extends TwinfieldError {
	override name = 'BudgetNotFoundError';

	readonly budgetCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(budgetCode: string, reason: string, options?: ErrorOptions) {
		super(`Budget ${budgetCode} not found: ${reason}`, options);
		this.budgetCode = budgetCode;
		this.reason = reason;
	}
}
