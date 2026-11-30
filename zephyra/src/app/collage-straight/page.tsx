import type { Metadata } from "next";
import CollageView from "../collage/CollageView";

export const metadata: Metadata = { title: "Brenda Ponce", robots: { index: false, follow: false } };

export default function CollageStraight() {
  return <CollageView variant="straight" />;
}
