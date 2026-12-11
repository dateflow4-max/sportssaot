import { createServerFn } from "@tanstack/react-start";
import { shownStoreName } from "../store.server";

// The store's name for the shared header and footer (src/routes/__root.tsx):
// the name in store.config.ts, else the Whop business's own name. Null when
// neither can be read; the header then says "Store".
export const loadStoreName = createServerFn({ method: "GET" }).handler(
	async (): Promise<string | null> => shownStoreName(),
);
