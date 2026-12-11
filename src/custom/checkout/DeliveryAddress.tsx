import { AddressElement } from "@whop/elements-react";
import { useId, useState } from "react";
import type { AddressValue } from "../../lib/checkout/order";
import { CHECKOUT_SETTINGS } from "../../lib/checkout/settings";
import { PHONE_LABEL, PHONE_RAW_LIMIT } from "../phone";

// The kit's delivery address form (components/checkout/SeededAddress.tsx),
// plus the buyer's phone in the store's own required field when the store
// asks for one (CHECKOUT_SETTINGS.requirePhone). Whop's address element has
// no phone field of its own (../phone.ts says why the store doesn't use its
// custom fields either). The phone is reported as typed (`onPhoneChange`);
// the page reads it with `shippingPhone` and holds Pay until it's one the
// supplier can use. The page keeps it, so a checkout that remounts keeps it
// too.
//
// The address seed must not follow later edits: the element would hear
// every keystroke back as an update.
export function DeliveryAddress(props: {
	seed: AddressValue | null;
	allowedCountries?: string[];
	onChange: (value: AddressValue) => void;
	phone: string;
	onPhoneChange: (phone: string) => void;
	// Shown under the phone field: the page's message for a number the
	// supplier can't use.
	phoneError?: string | null;
	onError: (message: string) => void;
}) {
	const [defaultValues] = useState(() =>
		props.seed ? { address: props.seed.address } : undefined,
	);
	const errorId = useId();
	return (
		<>
			<AddressElement
				className="ck-address-slot"
				labelMode="floating"
				layout="wrap"
				mode="shipping"
				name="split"
				allowedCountries={props.allowedCountries}
				defaultValues={defaultValues}
				onChange={(payload) =>
					props.onChange({
						complete: payload.complete,
						address: payload.address,
					})
				}
				onError={(event) => props.onError(event.message)}
			/>
			{CHECKOUT_SETTINGS.requirePhone ? (
				<label className="ck-phone">
					{PHONE_LABEL}
					<input
						className="ck-input"
						type="tel"
						inputMode="tel"
						autoComplete="shipping tel"
						name="shipping-phone"
						required
						aria-required="true"
						aria-invalid={props.phoneError ? true : undefined}
						aria-describedby={props.phoneError ? errorId : undefined}
						maxLength={PHONE_RAW_LIMIT}
						placeholder="(415) 555-2671"
						value={props.phone}
						onChange={(event) => props.onPhoneChange(event.target.value)}
					/>
					{props.phoneError ? (
						<span
							id={errorId}
							className="ck-error"
							role="alert"
							style={{ margin: 0 }}
						>
							{props.phoneError}
						</span>
					) : null}
				</label>
			) : null}
		</>
	);
}
