import {
	DESCRIPTION_LIMIT,
	factWarnings,
	MAX_IMAGES,
	POSTAGE_BUFFER,
	shipsFromText,
	TITLE_LIMIT,
	usd,
} from "../import/plan";
import { type Draft, optionProblem, photoSequence, type Priced } from "./import-client";

// One product's preview in the importer: what CJ said, and what the owner
// can change before Create (title, description, photos, options, packs,
// the price rule and each price). Nothing here writes anything.

type Props = {
	role: "hero" | "add-on";
	draft: Draft;
	priced: Priced[];
	line: string | null;
	disabled: boolean;
	onChange: (next: Draft) => void;
	onRemove?: () => void;
};

function money(value: number | null): string {
	return value === null || !Number.isFinite(value) ? "-" : usd(value);
}

export function DraftEditor(props: Props) {
	const { role, draft, priced, disabled, onChange } = props;
	const { facts } = draft;
	const set = (changes: Partial<Draft>) => onChange({ ...draft, ...changes });
	const chosenPhotos = draft.photos.filter(Boolean).length;
	const warnings = factWarnings(facts, [
		draft.title,
		draft.description,
		...draft.rows.filter((row) => row.include).flatMap((row) => row.values),
	]);
	const optionIssue = optionProblem(draft);
	const shipsTone = facts.shipsFrom === "cj_warehouse" ? "good" : "caution";
	const aging = priced.find((entry) => entry.aging)?.aging ?? null;
	const heading = role === "hero" ? "Your product" : "Add-on";

	return (
		<section className="ad-card" aria-labelledby={`draft-${role}`}>
			<div className="ad-row" style={{ justifyContent: "space-between" }}>
				<h2 id={`draft-${role}`}>{heading}</h2>
				{props.onRemove && !disabled ? (
					<button type="button" className="ad-link-button" onClick={props.onRemove}>
						Remove
					</button>
				) : null}
			</div>
			<div className="ad-badges">
				<span className="ad-badge" data-tone={shipsTone}>
					{shipsFromText(facts)}
				</span>
				{facts.listedNum !== null ? (
					<span className="ad-badge">
						Listed by {facts.listedNum.toLocaleString("en-US")} store{facts.listedNum === 1 ? "" : "s"} on CJ
					</span>
				) : null}
				{aging ? <span className="ad-badge">CJ delivery estimate: {aging} days</span> : null}
				<span className="ad-badge ad-mono">CJ {facts.pid}</span>
			</div>

			{warnings.map((warning) => (
				<p key={warning.text} className="ad-warn" data-tone={warning.tone}>
					{warning.text}
				</p>
			))}

			{role === "hero" && facts.shipsFrom === "partner" ? (
				<label className="ad-check">
					<input
						type="checkbox"
						checked={draft.partnerOk}
						disabled={disabled}
						onChange={(event) => set({ partnerOk: event.target.checked })}
					/>
					<span>Use this partner supplier's product anyway.</span>
				</label>
			) : null}

			<div className="ad-section">
				<div className="ad-field">
					<label htmlFor={`title-${role}`}>Title</label>
					<input
						id={`title-${role}`}
						className="ad-input"
						maxLength={TITLE_LIMIT}
						value={draft.title}
						disabled={disabled}
						onChange={(event) => set({ title: event.target.value })}
					/>
					<span className="ad-hint">
						{draft.title.length} of {TITLE_LIMIT} characters.
					</span>
				</div>
				<div className="ad-field">
					<label htmlFor={`description-${role}`}>Description (plain text)</label>
					<textarea
						id={`description-${role}`}
						className="ad-input ad-textarea"
						maxLength={DESCRIPTION_LIMIT}
						value={draft.description}
						disabled={disabled}
						onChange={(event) => set({ description: event.target.value })}
					/>
					<span className="ad-hint">
						{draft.description.length.toLocaleString("en-US")} of{" "}
						{DESCRIPTION_LIMIT.toLocaleString("en-US")} characters.
					</span>
				</div>
			</div>

			<div className="ad-section">
				<h3>
					Photos ({chosenPhotos} of up to {MAX_IMAGES})
				</h3>
				{facts.images.length === 0 ? (
					<p className="ad-hint">CJ has no photos for this product.</p>
				) : (
					<div className="ad-photos">
						{photoSequence(draft).map((index) => {
							const url = facts.images[index] ?? "";
							const on = draft.photos[index] ?? false;
							const full = !on && chosenPhotos >= MAX_IMAGES;
							return (
								<button
									key={url}
									type="button"
									className="ad-photo"
									aria-pressed={on}
									aria-label={`Photo ${index + 1}${on ? ", used" : ", not used"}`}
									disabled={disabled || full}
									onClick={() =>
										set({ photos: draft.photos.map((value, at) => (at === index ? !value : value)) })
									}
								>
									<img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" />
									<span className="ad-photo-mark" aria-hidden="true">
										{on ? "✓" : "+"}
									</span>
								</button>
							);
						})}
					</div>
				)}
				<p className="ad-hint" style={{ marginTop: 8 }}>
					Tap a photo to use it or leave it out. The first one leads the gallery.
				</p>
			</div>

			<div className="ad-section">
				<h3>Options</h3>
				{draft.optionNames.length > 0 ? (
					<div className="ad-row" style={{ marginBottom: 10 }}>
						{draft.optionNames.map((name, index) => (
							<label key={index} className="ad-field" style={{ margin: 0 }}>
								<span className="ad-hint">Option name {index + 1}</span>
								<input
									className="ad-input ad-input-mid"
									value={name}
									maxLength={30}
									disabled={disabled}
									onChange={(event) =>
										set({
											optionNames: draft.optionNames.map((value, at) =>
												at === index ? event.target.value : value,
											),
										})
									}
								/>
							</label>
						))}
					</div>
				) : null}
				<div className="ad-table-wrap">
					<table className="ad-table">
						<thead>
							<tr>
								<th>Sell</th>
								<th>Photo</th>
								{draft.optionNames.map((name, index) => (
									<th key={index}>{name || `Option ${index + 1}`}</th>
								))}
								<th>CJ's name for it</th>
								<th className="ad-num">US stock</th>
								<th className="ad-num">CJ price</th>
							</tr>
						</thead>
						<tbody>
							{draft.rows.map((row, rowIndex) => {
								const variant = facts.variants.find((entry) => entry.vid === row.vid);
								if (!variant) return null;
								const update = (changes: Partial<typeof row>) =>
									set({
										rows: draft.rows.map((entry, at) => (at === rowIndex ? { ...entry, ...changes } : entry)),
									});
								return (
									<tr key={row.vid}>
										<td>
											<input
												type="checkbox"
												aria-label={`Sell ${variant.key || "this option"}`}
												checked={row.include}
												disabled={disabled}
												onChange={(event) => update({ include: event.target.checked })}
											/>
										</td>
										<td>
											{variant.image ? (
												<label className="ad-row" style={{ gap: 6 }}>
													<img
														className="ad-thumb"
														src={variant.image}
														alt=""
														loading="lazy"
														referrerPolicy="no-referrer"
													/>
													<input
														type="checkbox"
														aria-label="Use this option's photo"
														checked={row.photo}
														disabled={disabled || !row.include}
														onChange={(event) => update({ photo: event.target.checked })}
													/>
												</label>
											) : (
												<span className="ad-small">none</span>
											)}
										</td>
										{row.values.map((value, valueIndex) => (
											<td key={valueIndex}>
												<input
													className="ad-input ad-input-mid"
													value={value}
													maxLength={40}
													aria-label={`${draft.optionNames[valueIndex] ?? "Option"} value`}
													disabled={disabled || !row.include}
													onChange={(event) =>
														update({
															values: row.values.map((entry, at) =>
																at === valueIndex ? event.target.value : entry,
															),
														})
													}
												/>
											</td>
										))}
										<td className="ad-wrap ad-small">{variant.key || "-"}</td>
										<td className="ad-num">{variant.usStock.toLocaleString("en-US")}</td>
										<td className="ad-num">{usd(variant.cost)}</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
				{optionIssue ? (
					<p className="ad-status" data-tone="bad">
						{optionIssue}
					</p>
				) : draft.optionNames.length > 0 && draft.rows.filter((row) => row.include).length === 1 ? (
					<p className="ad-hint" style={{ marginTop: 8 }}>
						With one option chosen, the store sells it without an option picker.
					</p>
				) : null}
				<label className="ad-check" style={{ marginTop: 12 }}>
					<input
						type="checkbox"
						checked={draft.packs}
						disabled={disabled}
						onChange={(event) => set({ packs: event.target.checked, prices: {}, compares: {} })}
					/>
					<span>
						Sell 1, 2 and 3 packs. CJ ships 2 or 3 of the item in one parcel, and each pack is
						priced from its own landed cost.
					</span>
				</label>
			</div>

			<div className="ad-section">
				<h3>Prices</h3>
				<div className="ad-row" style={{ marginBottom: 10 }}>
					<label className="ad-field" style={{ margin: 0 }}>
						<span className="ad-hint">Price = landed cost x</span>
						<input
							className="ad-input ad-input-sm"
							inputMode="decimal"
							value={draft.markup}
							disabled={disabled}
							onChange={(event) => set({ markup: event.target.value })}
						/>
					</label>
					<label className="ad-field" style={{ margin: 0 }}>
						<span className="ad-hint">Compare-at = price x (1: none; only for a real former price)</span>
						<input
							className="ad-input ad-input-sm"
							inputMode="decimal"
							value={draft.compareFactor}
							disabled={disabled}
							onChange={(event) => set({ compareFactor: event.target.value })}
						/>
					</label>
					<button
						type="button"
						className="ad-button"
						data-kind="quiet"
						disabled={disabled}
						onClick={() => set({ prices: {}, compares: {} })}
					>
						Reset prices to the rule
					</button>
				</div>
				{role === "add-on" ? (
					<p className="ad-hint">
						The add-on ships in your product's parcel, so its shipping is only what it adds to an order.
					</p>
				) : (
					<p className="ad-hint">
						Landed cost is CJ's price, CJ's shipping (the higher of a near and a far US address) and
						a {usd(POSTAGE_BUFFER)} buffer: MyCJ has asked more postage than CJ showed on the order
						(up to {usd(POSTAGE_BUFFER)} more on one order). Profit is an estimate: it takes off
						Whop's fees (about 4.7% + $0.37) and $2.00 for refunds.
					</p>
				)}
				<div className="ad-table-wrap">
					<table className="ad-table">
						<thead>
							<tr>
								<th>Option</th>
								{draft.packs ? <th>Pack</th> : null}
								<th className="ad-num">For sale</th>
								<th className="ad-num">Shipping</th>
								<th className="ad-num">Landed</th>
								<th>Price</th>
								<th>Compare-at</th>
								<th className="ad-num">Profit before ads (estimate)</th>
							</tr>
						</thead>
						<tbody>
							{priced.map((entry) => {
								const { combo } = entry;
								return (
									<tr key={combo.key}>
										<td className="ad-wrap">
											{combo.row.values.filter(Boolean).join(" / ") || facts.name}
											{entry.problem ? (
												<span className="ad-small ad-negative" style={{ display: "block" }}>
													{entry.problem}
												</span>
											) : null}
										</td>
										{draft.packs ? <td>{combo.units}</td> : null}
										<td className="ad-num">{combo.stock.toLocaleString("en-US")}</td>
										<td className="ad-num">
											{entry.ship === null ? (props.line ? "..." : "-") : usd(entry.ship)}
										</td>
										<td className="ad-num">{money(entry.landed)}</td>
										<td>
											<input
												className="ad-input ad-input-sm"
												inputMode="decimal"
												aria-label="Price"
												placeholder={entry.suggested === null ? "" : entry.suggested.toFixed(2)}
												value={draft.prices[combo.key] ?? ""}
												disabled={disabled}
												onChange={(event) =>
													set({ prices: { ...draft.prices, [combo.key]: event.target.value } })
												}
											/>
										</td>
										<td>
											<input
												className="ad-input ad-input-sm"
												inputMode="decimal"
												aria-label="Compare-at price"
												placeholder={entry.compareAt === null || !Number.isFinite(entry.compareAt) ? "none" : entry.compareAt.toFixed(2)}
												value={draft.compares[combo.key] ?? ""}
												disabled={disabled}
												onChange={(event) =>
													set({ compares: { ...draft.compares, [combo.key]: event.target.value } })
												}
											/>
										</td>
										<td className={`ad-num${entry.profit !== null && entry.profit < 0 ? " ad-negative" : ""}`}>
											{money(entry.profit)}
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
				{priced.length === 0 ? (
					<p className="ad-status" data-tone="bad">
						Nothing to sell: pick an option with enough US stock.
					</p>
				) : null}
				<p className="ad-hint" style={{ marginTop: 8 }}>
					Leave a price empty to use the rule (shown faded). Stock follows CJ's own stock in the
					warehouse it ships from.
				</p>
			</div>
		</section>
	);
}
