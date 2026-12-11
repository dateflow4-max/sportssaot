import { COUNTRIES } from "../../../lib/checkout/countries";

// The buyer's address as CJ's createOrderV2 wants it: CJ's own country names
// and US state names. Pure; supplier.server.ts `buildOrder` uses it.

const COUNTRY = /^[A-Z]{2}$/;

// CJ's spelling where it differs from the checkout's country list.
const CJ_COUNTRY_NAMES: Record<string, string> = {
	US: "United States",
	GB: "United Kingdom",
};

/**
 * The English country name CJ's createOrderV2 wants in `shippingCountry`,
 * for an ISO 3166-1 alpha-2 code. Null for a code the checkout doesn't know.
 */
export function cjCountryName(code: string | null | undefined): string | null {
	const upper = (code ?? "").trim().toUpperCase();
	if (!COUNTRY.test(upper)) return null;
	const name =
		CJ_COUNTRY_NAMES[upper] ??
		COUNTRIES.find((country) => country.code === upper)?.name;
	return name ? name.replaceAll("&", "and") : null;
}

const US_STATES: Record<string, string> = {
	AL: "Alabama",
	AK: "Alaska",
	AZ: "Arizona",
	AR: "Arkansas",
	CA: "California",
	CO: "Colorado",
	CT: "Connecticut",
	DE: "Delaware",
	DC: "District of Columbia",
	FL: "Florida",
	GA: "Georgia",
	HI: "Hawaii",
	ID: "Idaho",
	IL: "Illinois",
	IN: "Indiana",
	IA: "Iowa",
	KS: "Kansas",
	KY: "Kentucky",
	LA: "Louisiana",
	ME: "Maine",
	MD: "Maryland",
	MA: "Massachusetts",
	MI: "Michigan",
	MN: "Minnesota",
	MS: "Mississippi",
	MO: "Missouri",
	MT: "Montana",
	NE: "Nebraska",
	NV: "Nevada",
	NH: "New Hampshire",
	NJ: "New Jersey",
	NM: "New Mexico",
	NY: "New York",
	NC: "North Carolina",
	ND: "North Dakota",
	OH: "Ohio",
	OK: "Oklahoma",
	OR: "Oregon",
	PA: "Pennsylvania",
	RI: "Rhode Island",
	SC: "South Carolina",
	SD: "South Dakota",
	TN: "Tennessee",
	TX: "Texas",
	UT: "Utah",
	VT: "Vermont",
	VA: "Virginia",
	WA: "Washington",
	WV: "West Virginia",
	WI: "Wisconsin",
	WY: "Wyoming",
	PR: "Puerto Rico",
	GU: "Guam",
	VI: "U.S. Virgin Islands",
	AS: "American Samoa",
	MP: "Northern Mariana Islands",
	AA: "Armed Forces Americas",
	AE: "Armed Forces Europe",
	AP: "Armed Forces Pacific",
};

/**
 * The state or province as CJ's own examples write it: a US state's code
 * ("NY") becomes its name ("New York"). Anything else is kept as written.
 */
export function cjProvince(
	countryCode: string,
	state: string | null | undefined,
): string | null {
	const value = (state ?? "").trim();
	if (!value) return null;
	if (countryCode.trim().toUpperCase() === "US") {
		return US_STATES[value.toUpperCase()] ?? value;
	}
	return value;
}
