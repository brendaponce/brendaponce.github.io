import type { Metadata } from "next";
import CollageView from "./CollageView";

export const metadata: Metadata = { title: "Brenda Ponce", robots: { index: false, follow: false } };

export default function Collage() {
  return <CollageView variant="diagonal" />;
}
