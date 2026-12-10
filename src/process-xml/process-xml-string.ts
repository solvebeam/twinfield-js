import { UnexpectedResponseError } from '../errors.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import { child, text } from '../soap/xml.js';
import type { Twinfield } from '../twinfield.js';
import { normalizeProcessXmlRequest } from './process-xml.js';

/**
 * Sends a ProcessXml request and returns the response as text (the content of `ProcessXmlStringResult`), without
 * reading it: for the few responses without a `result` attribute, such as `<browsefields>`.
 *
 * @internal
 */
export async function processXmlString(
	twinfield: Twinfield,
	request: string | XmlFragment,
	signal: AbortSignal | undefined,
): Promise<string> {
	const body = element('ProcessXmlString', element('xmlRequest', normalizeProcessXmlRequest(request)));
	const payload = await twinfield.call('processxml', 'http://www.twinfield.com/ProcessXmlString', body, signal);

	if (payload.name !== 'ProcessXmlStringResponse') {
		throw new UnexpectedResponseError(`Expected <ProcessXmlStringResponse>, got <${payload.name}>.`);
	}

	const result = child(payload.value, 'ProcessXmlStringResult');

	if (result === undefined) {
		throw new UnexpectedResponseError('ProcessXmlStringResponse/ProcessXmlStringResult is missing.');
	}

	return text(result);
}
