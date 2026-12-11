import { createFileRoute } from "@tanstack/react-router";
import { AdminHub } from "../dropship/admin/AdminHub";

export const Route = createFileRoute("/admin/")({
	component: AdminHub,
});
