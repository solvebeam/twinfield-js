const WILDCARDS: Readonly<Record<string, string>> = { '*': '.*', '?': '.', '#': '[0-9]' };

/**
 * The mask as a regular expression, anchored on both ends.
 *
 * A mask is the syntax Twinfield uses for the codes of a dimension type: `[…]` one character from a set or range,
 * `*` any number of characters, `?` one character and `#` one digit; every other character stands for itself.
 * Codes are case-sensitive, as Twinfield codes are upper case.
 */
export function codeMaskRegExp(mask: string): RegExp {
	let source = '';

	for (let index = 0; index < mask.length; index++) {
		const character = mask.charAt(index);
		const end = character === '[' ? mask.indexOf(']', index + 1) : -1;

		if (end > index + 1) {
			source += characterClass(mask.slice(index + 1, end));
			index = end;
			continue;
		}

		source += WILDCARDS[character] ?? escaped(character, /[\\^$.*+?()[\]{}|/]/);
	}

	return new RegExp(`^${source}$`, 'u');
}

/**
 * Whether the code matches the mask of a dimension type, e.g. before creating a dimension of that type.
 *
 * ```ts
 * const customers = await twinfield.company('1000').dimensionTypes.get('DEB');
 * matchesCodeMask(customers.mask, '1010'); // true for the mask 1[0-9][0-9][0-9]
 * ```
 */
export function matchesCodeMask(mask: string, code: string): boolean {
	return codeMaskRegExp(mask).test(code);
}

/** `[0-9]` or `[ABC]`: every character stands for itself, except `-` between two characters. */
function characterClass(set: string): string {
	let source = '';

	for (let index = 0; index < set.length; index++) {
		const character = set.charAt(index);
		const isRange = character === '-' && index > 0 && index < set.length - 1;

		source += isRange ? '-' : escaped(character, /[\\^\]-]/);
	}

	return `[${source}]`;
}

/** Escapes the character when it matches `special`: in Unicode mode only syntax characters may be escaped. */
function escaped(character: string, special: RegExp): string {
	return special.test(character) ? `\\${character}` : character;
}
