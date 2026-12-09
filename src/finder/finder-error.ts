import { TwinfieldError } from '../errors.js';

export type FinderMessageType = 'Error' | 'Warning' | 'Informational';

/** A `<MessageOfErrorCodes>` of a Finder response. */
export interface FinderMessage {
	type: FinderMessageType;
	/** E.g. `OptionNotAllowed`, `NoAccessToOffice`, `InvalidFinderType`. */
	code: string;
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
