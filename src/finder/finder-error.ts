import { TwinfieldError } from '../errors.js';

export type FinderMessageType = 'Error' | 'Warning' | 'Informational';

/**
 * Codes of the messages in a Finder response (`ErrorCodes` in the WSDL of `finder.asmx`). Seen live:
 * `OptionNotAllowed` (unknown option), `OptionMandatory` (e.g. `article` for `SAR`), `ParameterOutOfRange` (search
 * field outside 0–4) and `OptionCompanyAndOptionOfficeCannotBeBothProvided`.
 *
 * ```ts
 * if (error.messages.some((message) => message.code === FinderErrorCode.NoAccessToOffice)) { … }
 * ```
 */
export const FinderErrorCode = {
	NoAccessToOffice: 'NoAccessToOffice',
	OptionNotAllowed: 'OptionNotAllowed',
	InvalidBooleanOptionValue: 'InvalidBooleanOptionValue',
	InvalidIntegerOptionValue: 'InvalidIntegerOptionValue',
	InvalidDecimalOptionValue: 'InvalidDecimalOptionValue',
	InvalidEnumerationOptionValue: 'InvalidEnumerationOptionValue',
	OptionValueOutOfRange: 'OptionValueOutOfRange',
	ParameterOutOfRange: 'ParameterOutOfRange',
	InvalidFinderType: 'InvalidFinderType',
	ParameterTooSmall: 'ParameterTooSmall',
	OptionLevelMandatoryForSectionTeq: 'OptionLevelMandatoryForSectionTeq',
	OptionIcIncompatibleWithOptionHidden: 'OptionIcIncompatibleWithOptionHidden',
	InvalidDateTimeOptionLength: 'InvalidDateTimeOptionLength',
	InvalidDateTimeOptionValue: 'InvalidDateTimeOptionValue',
	InvalidDateTimeOptionOutOfRange: 'InvalidDateTimeOptionOutOfRange',
	OptionMandatory: 'OptionMandatory',
	AccessDenied: 'AccessDenied',
	DisableAccessRulesNotAllowed: 'DisableAccessRulesNotAllowed',
	Option1MandatoryIfOption2IsUsed: 'Option1MandatoryIfOption2IsUsed',
	OptionAvailableForAbnAmroSignUpOnlyIsIncompatibleWithOfficeWildCard:
		'OptionAvailableForAbnAmroSignUpOnlyIsIncompatibleWithOfficeWildCard',
	OptionCompanyAndOptionOfficeCannotBeBothProvided: 'OptionCompanyAndOptionOfficeCannotBeBothProvided',
} as const;

export type FinderErrorCode = (typeof FinderErrorCode)[keyof typeof FinderErrorCode];

/** A `<MessageOfErrorCodes>` of a Finder response. */
export interface FinderMessage {
	type: FinderMessageType;
	/** One of {@link FinderErrorCode}, or a code Twinfield added later. */
	code: FinderErrorCode | (string & {});
	text: string;
	parameters: string[];
}

/** The Finder search answered with one or more messages of type `Error`. */
export class FinderError extends TwinfieldError {
	override name = 'FinderError';

	readonly type: string;
	/** The error messages; at least one. */
	readonly messages: FinderMessage[];

	constructor(type: string, messages: FinderMessage[]) {
		const [first] = messages;

		if (first === undefined) {
			throw new TypeError('A Finder error needs at least one message.');
		}

		let message = `Finder ${type}: ${first.text} (${first.code})`;

		if (messages.length > 1) {
			message += ` (and ${messages.length - 1} more errors)`;
		}

		super(message);
		this.type = type;
		this.messages = messages;
	}
}
