/** The two photo pages. A photo belongs to exactly one: the main wall (/) or the prints page (/prints). */
export const COLLECTIONS = ["main", "prints"] as const;
export type Collection = (typeof COLLECTIONS)[number];
export const COLLECTION_LABEL: Record<Collection, string> = { main: "Main page", prints: "Prints" };
export const isCollection = (v: unknown): v is Collection => v === "main" || v === "prints";

/** A photo as stored (keys point at files in storage). */
export interface PhotoRecord {
  id: string;
  title: string;
  location: string; // where it was taken, e.g. "Lisbon, Portugal" ('' if not set)
  takenAt: string; // ISO date the photo was taken (or file date)
  createdAt: string; // ISO date it was added to the site
  width: number;
  height: number;
  fullKey: string; // large, sharp version
  thumbKey: string; // smaller version used on the wall
}

/** A photo as the browser sees it (keys turned into URLs). */
export interface Photo {
  id: string;
  collection: Collection;
  title: string;
  location: string;
  takenAt: string;
  width: number;
  height: number;
  fullUrl: string;
  thumbUrl: string;
}

export interface NewPhoto {
  title: string;
  location: string;
  takenAt: string;
  width: number;
  height: number;
}

/** Social links the owner can set in admin. A value is a full web address, or "" when not set. */
export const SOCIAL_KEYS = ["instagram", "tiktok", "reddit", "substack"] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];
export type Socials = Record<SocialKey, string>;
export interface Settings {
  socials: Socials;
}
