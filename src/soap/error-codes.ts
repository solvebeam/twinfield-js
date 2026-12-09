/**
 * Error codes of the classic Twinfield web services, as found in `<detail><code>` of a SOAP fault
 * ({@link ClassicServiceFaultError.errorCode}).
 */
export const ErrorCode = {
	UnexpectedException: '100',
	AuthenticationMissing: '101',
	AccessDenied: '102',
	CredentialsNoLongerValid: '103',
	LogonDeleted: '104',
	LogonDisabled: '105',
	OrganisationInactive: '106',
	SmsFailed: '107',
	ClusterInvalid: '108',
	NoAccessToCompany: '109',
	LoginNotAllowedOnServer: '110',
	ClientSoftwareNotAllowed: '122',
	LoggedOff: '168',
	InvalidZlibData: '186',
	InvalidXmlData: '187',
	OrganisationUserCodeClaimMissing: '351',
	OrganisationCodeClaimMissing: '352',
	OrganisationIdClaimMissing: '353',
	TokenInvalid: '354',
	TokenNotValidated: '358',
	CompanyIdMissing: '359',
	AccessTokenAndSessionId: '360',
	CompanyIdAndCompanyCode: '361',
	CompanyNotSupported: '362',
	PaymentFormatNotSupported: '383',
	PaymentFormatNotSupported384: '384',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
