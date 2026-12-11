import type { WhopConstructor } from "@whop/elements";
import { WhopElements } from "@whop/elements-react";
import { type ReactNode, useEffect, useState } from "react";
import { ENVIRONMENT, loadElements } from "../../lib/checkout/environment";

// Whop's elements for the hub's tabs. They load in the browser only (server
// rendering shows the fallback), the same way the checkout loads them.

export function HubElements(props: { children: ReactNode }) {
	const [elements, setElements] = useState<Promise<WhopConstructor> | null>(null);
	const [failed, setFailed] = useState<null | (() => void)>(null);
	useEffect(() => {
		setElements(loadElements());
	}, []);
	if (failed) {
		return (
			<p className="ad-status" data-tone="bad">
				Whop's dashboard parts didn't load.{" "}
				<button
					type="button"
					className="ad-link-button"
					onClick={() => {
						const retry = failed;
						setFailed(null);
						retry();
					}}
				>
					Try again
				</button>
			</p>
		);
	}
	return (
		<WhopElements
			elements={elements}
			environment={ENVIRONMENT}
			onLoadError={(_failure, retry) => setFailed(() => retry)}
		>
			{props.children}
		</WhopElements>
	);
}

export function ElementTokenNote(props: { status: number | null }) {
	if (props.status === null) return <p className="ad-hint">Loading...</p>;
	return (
		<p className="ad-status" data-tone="bad">
			{props.status === 404
				? "Sign in as the store's owner first."
				: "Whop didn't give this page a viewing token just now. Reload in a minute."}
		</p>
	);
}
