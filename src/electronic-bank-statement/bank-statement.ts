import type { ResultReader } from '../command-query/result-reader.js';
import type { CompanyReference } from '../organisation.js';

/** `credit`: money received by the bank; `debit`: money paid by the bank. */
export type BankStatementDebitCredit = 'debit' | 'credit';

/**
 * An electronic bank statement as Twinfield keeps it (BankStatementService), with its lines and how Twinfield
 * allocated them. Not the result of an import (`ElectronicBankStatement`): this one also has the allocation rule,
 * the matchings and whether the statement is posted.
 */
export interface BankStatement {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	/** The code of the bank book, e.g. `RABO`. */
	readonly bankBook: string;
	/** The statement number, e.g. `1674`. */
	readonly number: number;
	/** Tells apart statements imported twice with the same number; usually `1`. */
	readonly subId: number;
	/** The account number (BBAN) of the bank account; `null` when Twinfield gives none. */
	readonly accountNumber: string | null;
	readonly iban: string | null;
	/** `yyyy-mm-dd`. */
	readonly date: string;
	/** E.g. `EUR`. */
	readonly currency: string;
	readonly openingBalance: string;
	readonly closingBalance: string;
	readonly lines: readonly BankStatementLine[];
	/** The number of the bank transaction the statement is posted as; `null` while not posted. */
	readonly transactionNumber: number | null;
}

/**
 * A line of a bank statement, with how Twinfield allocated it. Text fields are `null` when Twinfield gives them
 * empty or nil; banks often leave out the account number of the other party, the payment reference or the
 * end-to-end ID.
 */
export interface BankStatementLine {
	/** The line number within the statement, e.g. `1`. */
	readonly lineId: number;
	/** Positive for money received, negative for money paid. */
	readonly amount: string;
	/** In the base currency of the company, with the same sign. */
	readonly baseAmount: string;
	readonly contraAccountNumber: string | null;
	readonly contraIban: string | null;
	readonly contraAccountName: string | null;
	readonly paymentReference: string | null;
	readonly description: string | null;
	/** The transaction type code of the bank, e.g. `N541`. */
	readonly transactionTypeId: string | null;
	readonly reference: string | null;
	readonly endToEndId: string | null;
	readonly returnReason: string | null;
	/** How Twinfield recognised the line; `null` when it was not recognised automatically. */
	readonly recognition: BankStatementAllocationRecognition | null;
	/** The conditions of the allocation rule; empty when none was used. */
	readonly allocationMethods: readonly BankStatementAllocationMethod[];
	readonly allocations: readonly BankStatementAllocation[];
	readonly allocationRuleStorageLevel: BankStatementAllocationRuleStorageLevel;
}

/**
 * Where (part of) a line is booked: a general ledger account, a customer, a supplier or the suspense account. The
 * amount is positive; `debitCredit` is the side of the contra booking: money received is booked `credit`.
 */
export interface BankStatementAllocation {
	readonly type: BankStatementAllocationType;
	readonly amount: string;
	/** In the base currency of the company. */
	readonly baseAmount: string;
	readonly debitCredit: BankStatementDebitCredit;
	/** The dimension codes by position 1 to 6; only the filled positions. */
	readonly dimensions: Readonly<Partial<Record<1 | 2 | 3 | 4 | 5 | 6, string>>>;
	/** E.g. `[editable_description]`; `null` when there is none. */
	readonly descriptionFormat: string | null;
	/** Whether the description format is saved in the allocation rule. */
	readonly saveDescriptionFormatToAllocationRule: boolean;
	readonly chequeNumber: string | null;
	readonly payingInSlipNumber: number | null;
	readonly vatLines: readonly BankStatementVatLine[];
	readonly matchings: readonly BankStatementMatching[];
}

/** A transaction line an allocation is matched with, e.g. purchase invoice `INK 202601319` line 1. */
export interface BankStatementMatching {
	/** The day book (transaction type) code, e.g. `INK`. */
	readonly dayBook: string;
	readonly number: number;
	readonly lineId: number;
	/** In the base currency, with the sign of the matched line (negative for a purchase invoice). */
	readonly baseValue: string;
}

/** The VAT of an allocation. */
export interface BankStatementVatLine {
	/** The VAT code, e.g. `VH`. */
	readonly code: string;
	readonly turnover: string;
	readonly value: string;
	/** Whether a user changed the VAT value Twinfield calculated. */
	readonly valueOverridden: boolean;
}

/**
 * A condition of the allocation rule that allocated a line, e.g. "the IBAN of the other party". `text` is set for
 * the text types, `amountOperator` and `amount` for `Amount`.
 */
export interface BankStatementAllocationMethod {
	readonly type: BankStatementAllocationMethodType;
	readonly text: string | null;
	readonly amountOperator: BankStatementAmountOperator | null;
	readonly amount: string | null;
}

const ALLOCATION_TYPES = [
	'Suspense',
	'GeneralLedger',
	'Customer',
	'Supplier',
	'SupplierCheque',
	'PayingInSlip',
] as const;
/** What a line is allocated to; `Suspense` when Twinfield could not allocate it. */
export type BankStatementAllocationType = (typeof ALLOCATION_TYPES)[number];

const RECOGNITIONS = [
	'AllocationRule',
	'ContraAccountNumber',
	'ContraIban',
	'InvoiceNumber',
	'RelationCode',
	'ChequeNumber',
	'PayingInSlipNumber',
	'PaymentResult',
] as const;
/** How Twinfield recognised a line for allocation. */
export type BankStatementAllocationRecognition = (typeof RECOGNITIONS)[number];

const STORAGE_LEVELS = ['NotStored', 'LocalBank', 'LocalOffice', 'TemplateBank', 'TemplateOffice'] as const;
/** Whether and where the allocation of a line is saved as an allocation rule. Values of the WSDL. */
export type BankStatementAllocationRuleStorageLevel = (typeof STORAGE_LEVELS)[number];

const METHOD_TYPES = [
	'Description',
	'ContraAccountNumber',
	'ContraIban',
	'ContraAccountName',
	'TransactionTypeId',
	'Reference',
	'Amount',
] as const;
/** What an allocation rule looks at. */
export type BankStatementAllocationMethodType = (typeof METHOD_TYPES)[number];

const AMOUNT_OPERATORS = [
	'Equal',
	'NotEqual',
	'LessThan',
	'LessThanOrEqualTo',
	'MoreThan',
	'MoreThanOrEqualTo',
] as const;
/** How an allocation rule compares the amount of a line. */
export type BankStatementAmountOperator = (typeof AMOUNT_OPERATORS)[number];

/** Error codes of the BankStatementService, in `CommandQueryFaultError.errorCode` (type `BankStatementServiceFault`). */
export const BankStatementServiceFaultCode = {
	/** The method is disabled. In the WSDL, not in the documentation. */
	MethodIsDisabled: 'MethodIsDisabled',
} as const;

export type BankStatementServiceFaultCode =
	(typeof BankStatementServiceFaultCode)[keyof typeof BankStatementServiceFaultCode];

/** From a `BankStatement` element of the `GetBankStatementsResult`. */
export function bankStatementFromResult(statement: ResultReader, company: CompanyReference): BankStatement {
	return {
		company,
		bankBook: statement.string('Code'),
		number: statement.int('Number'),
		subId: statement.int('SubId'),
		accountNumber: statement.nullableString('AccountNumber'),
		iban: statement.nullableString('Iban'),
		// Statements are dated at midnight.
		date: statement.dateTime('StatementDate').slice(0, 10),
		currency: statement.string('Currency'),
		openingBalance: statement.amount('OpeningBalance'),
		closingBalance: statement.amount('ClosingBalance'),
		lines: statement.list('Lines', 'BankStatementLine').map(lineFromResult),
		transactionNumber: statement.nullableWholeNumber('TransactionNumber'),
	};
}

function lineFromResult(line: ResultReader): BankStatementLine {
	return {
		lineId: line.int('LineId'),
		amount: line.amount('Amount'),
		baseAmount: line.amount('BaseAmount'),
		contraAccountNumber: line.nullableString('ContraAccountNumber'),
		contraIban: line.nullableString('ContraIban'),
		contraAccountName: line.nullableString('ContraAccountName'),
		paymentReference: line.nullableString('PaymentReference'),
		description: line.nullableString('Description'),
		transactionTypeId: line.nullableString('TransactionTypeId'),
		reference: line.nullableString('Reference'),
		endToEndId: line.nullableString('EndToEndId'),
		returnReason: line.nullableString('ReturnReason'),
		recognition: line.nullableEnum('Recognition', RECOGNITIONS),
		allocationMethods: line.list('AllocationMethods', 'BankStatementAllocationMethod').map((method) => ({
			type: method.enum('Type', METHOD_TYPES),
			text: method.nullableString('Text'),
			amountOperator: method.nullableEnum('AmountOperator', AMOUNT_OPERATORS),
			amount: method.nullableAmount('Amount'),
		})),
		allocations: line.list('Allocations', 'BankStatementAllocation').map(allocationFromResult),
		allocationRuleStorageLevel: line.enum('AllocationRuleStorageLevel', STORAGE_LEVELS),
	};
}

function allocationFromResult(allocation: ResultReader): BankStatementAllocation {
	const dimensions: Partial<Record<1 | 2 | 3 | 4 | 5 | 6, string>> = {};

	for (const position of [1, 2, 3, 4, 5, 6] as const) {
		const code = allocation.nullableString(`Dimension${position}`);

		if (code !== null) {
			dimensions[position] = code;
		}
	}

	return {
		type: allocation.enum('Type', ALLOCATION_TYPES),
		amount: allocation.amount('Amount'),
		baseAmount: allocation.amount('BaseAmount'),
		debitCredit: allocation.enum('Sense', ['Debit', 'Credit'] as const) === 'Debit' ? 'debit' : 'credit',
		dimensions,
		descriptionFormat: allocation.nullableString('DescriptionFormat'),
		saveDescriptionFormatToAllocationRule: allocation.bool('SaveDescriptionFormatToAllocationRule'),
		chequeNumber: allocation.nullableString('ChequeNumber'),
		payingInSlipNumber: allocation.nullableWholeNumber('PayingInSlipNumber'),
		vatLines: allocation.list('VatLines', 'BankStatementVatLine').map((vatLine) => ({
			code: vatLine.string('Code'),
			turnover: vatLine.amount('Turnover'),
			value: vatLine.amount('Value'),
			valueOverridden: vatLine.bool('ValueOverridden'),
		})),
		matchings: allocation.list('Matchings', 'BankStatementMatching').map((matching) => ({
			dayBook: matching.string('Code'),
			number: matching.wholeNumber('Number'),
			lineId: matching.int('LineId'),
			baseValue: matching.amount('BaseValue'),
		})),
	};
}
