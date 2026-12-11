import { cjSupplier } from "./cj/supplier.server";
import { activeSupplierId, type Supplier, type SupplierId } from "./supplier";

// The suppliers this store has code for, and the one that ships its orders:
// `supplier` in src/custom/store.config.ts ("cj" by default). Server only.
//
// To add a supplier (SUPPLIERS.md): its id in supplier.ts SUPPLIER_IDS, its
// folder suppliers/<id>/ with a supplier.server.ts that exports it, and its
// line here. The build guard refuses a store.config.ts that names a
// supplier without both.

const SUPPLIERS: Record<SupplierId, Supplier> = {
	cj: cjSupplier,
};

/** The supplier with this id. */
export function supplierFor(id: SupplierId): Supplier {
	return SUPPLIERS[id];
}

/** The supplier that ships this store's orders. */
export function activeSupplier(): Supplier {
	return SUPPLIERS[activeSupplierId()];
}
