/** A Twinfield organisation (the customer account the user logged in to). */
export interface Organisation {
	/** GUID (`twf.organisationId`). */
	readonly id: string;
	/** Organisation code (`twf.organisationCode`), e.g. `EXAMPLE`. */
	readonly code: string;
}

/** A company (office, administration) within an organisation, by code. */
export interface CompanyReference {
	readonly organisation: Organisation;
	readonly code: string;
}

/** Whether two organisations are the same; GUIDs are compared case-insensitively. */
export function sameOrganisation(a: Organisation, b: Organisation): boolean {
	return a.id.toLowerCase() === b.id.toLowerCase();
}
