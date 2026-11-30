import type { Metadata } from "next";
import AdminApp from "./AdminApp";

export const metadata: Metadata = { title: "Brenda Ponce · Admin", robots: { index: false, follow: false } };

export default function AdminPage() {
  return <AdminApp />;
}
