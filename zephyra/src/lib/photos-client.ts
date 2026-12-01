import { BUCKET, supabase } from "./supabase-browser";
import { cleanSocials } from "./socials";
import { isCollection, type Collection, type Photo, type Settings, type Socials } from "./types";

interface Row {
  id: string;
  collection?: string | null; // missing until the database has been updated; treated as "main"
  title: string;
  location: string | null;
  taken_at: string;
  width: number;
  height: number;
  full_path: string;
  thumb_path: string;
}

const url = (key: string) => supabase().storage.from(BUCKET).getPublicUrl(key).data.publicUrl;

const toPhoto = (r: Row): Photo => ({
  id: r.id,
  collection: isCollection(r.collection) ? r.collection : "main",
  title: r.title,
  location: r.location ?? "",
  takenAt: r.taken_at,
  width: r.width,
  height: r.height,
  fullUrl: url(r.full_path),
  thumbUrl: url(r.thumb_path),
});

/**
 * Everyone can read photos; row-level security only restricts writing. Pass a collection to get only that
 * page's photos; leave it out to get everything (the admin does this). The filtering happens here rather
 * than in the query on purpose: the site keeps working even before the `collection` column exists in the
 * database, treating every existing photo as "main".
 */
export async function listPhotos(collection?: Collection): Promise<Photo[]> {
  const { data, error } = await supabase()
    .from("photos")
    .select("*")
    .order("taken_at", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const all = (data as Row[]).map(toPhoto);
  return collection ? all.filter((p) => p.collection === collection) : all;
}

/** Watermarked files are stored under a "-m" name, which is how we know a print has already been stamped. */
export const isMarked = (p: Photo) => /-m(-thumb)?\.jpg$/.test(p.fullUrl);

export interface NewPhoto {
  collection: Collection;
  marked?: boolean; // the files already carry the watermark
  title: string;
  location: string;
  takenAt: string;
  width: number;
  height: number;
  full: Blob;
  thumb: Blob;
}

/** Admin only (enforced by the database): upload both files, then record the photo. */
export async function addPhoto(p: NewPhoto): Promise<Photo> {
  const db = supabase();
  const id = crypto.randomUUID();
  const tag = p.marked ? "-m" : "";
  const fullKey = `${id}${tag}.jpg`;
  const thumbKey = `${id}${tag}-thumb.jpg`;
  const opts = { contentType: "image/jpeg", cacheControl: "31536000", upsert: false };
  const files = db.storage.from(BUCKET);

  const a = await files.upload(fullKey, p.full, opts);
  if (a.error) throw new Error(a.error.message);
  const b = await files.upload(thumbKey, p.thumb, opts);
  if (b.error) {
    await files.remove([fullKey]);
    throw new Error(b.error.message);
  }
  const { data, error } = await db
    .from("photos")
    .insert({
      id,
      // "main" is the column's default, so it is only sent for prints. That keeps ordinary uploads working
      // even if the database update (supabase/schema.sql) hasn't been run yet.
      ...(p.collection === "prints" ? { collection: "prints" } : {}),
      title: p.title.slice(0, 80),
      location: p.location.slice(0, 80),
      taken_at: p.takenAt,
      width: p.width,
      height: p.height,
      full_path: fullKey,
      thumb_path: thumbKey,
    })
    .select("*")
    .single();
  if (error) {
    await files.remove([fullKey, thumbKey]);
    throw new Error(error.message);
  }
  return toPhoto(data as Row);
}

export async function updatePhoto(id: string, patch: { title?: string; location?: string }): Promise<void> {
  const { data, error } = await supabase().from("photos").update(patch).eq("id", id).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Not allowed or not found");
}

export async function deletePhoto(id: string): Promise<void> {
  const db = supabase();
  const { data, error } = await db.from("photos").delete().eq("id", id).select("full_path, thumb_path");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Not allowed or not found");
  await db.storage.from(BUCKET).remove([data[0].full_path, data[0].thumb_path]);
}

export async function getSettings(): Promise<Settings> {
  const { data, error } = await supabase().from("settings").select("value").eq("key", "socials").maybeSingle();
  if (error) throw new Error(error.message);
  return { socials: cleanSocials((data?.value ?? undefined) as Record<string, unknown> | undefined) };
}

/** The About page text. Plain text; a blank line starts a new paragraph. */
export const ABOUT_MAX = 6000;

export async function getAbout(): Promise<string> {
  const { data, error } = await supabase().from("settings").select("value").eq("key", "about").maybeSingle();
  if (error) throw new Error(error.message);
  const text = (data?.value as { text?: unknown } | null)?.text;
  return typeof text === "string" ? text : "";
}

export async function saveAbout(text: string): Promise<void> {
  const { error } = await supabase().from("settings").upsert({ key: "about", value: { text: text.trim().slice(0, ABOUT_MAX) } });
  if (error) throw new Error(error.message);
}

export async function saveSocials(socials: Socials): Promise<void> {
  const { error } = await supabase().from("settings").upsert({ key: "socials", value: socials });
  if (error) throw new Error(error.message);
}

/**
 * Admin only: replace a photo's image files (after editing). New file names are used because the old
 * ones are cached by browsers for a year. The details (title, location, date) are kept.
 */
export async function replacePhotoImage(id: string, img: { full: Blob; thumb: Blob; width: number; height: number }, marked = false): Promise<Photo> {
  const db = supabase();
  const files = db.storage.from(BUCKET);
  const { data: old, error: e0 } = await db.from("photos").select("full_path, thumb_path").eq("id", id).single();
  if (e0 || !old) throw new Error(e0?.message ?? "Photo not found");

  const stamp = Date.now();
  const tag = marked ? "-m" : "";
  const fullKey = `${id}-${stamp}${tag}.jpg`;
  const thumbKey = `${id}-${stamp}${tag}-thumb.jpg`;
  const opts = { contentType: "image/jpeg", cacheControl: "31536000", upsert: false };
  const a = await files.upload(fullKey, img.full, opts);
  if (a.error) throw new Error(a.error.message);
  const b = await files.upload(thumbKey, img.thumb, opts);
  if (b.error) {
    await files.remove([fullKey]);
    throw new Error(b.error.message);
  }
  const { data, error } = await db
    .from("photos")
    .update({ full_path: fullKey, thumb_path: thumbKey, width: img.width, height: img.height })
    .eq("id", id)
    .select("*");
  if (error || !data?.length) {
    await files.remove([fullKey, thumbKey]);
    throw new Error(error?.message ?? "Not allowed or not found");
  }
  await files.remove([old.full_path, old.thumb_path]); // only after the new ones are safely in place
  return toPhoto(data[0] as Row);
}

/**
 * Admin only: rebuild a photo's wall image from its stored full-size file, at the current (sharper) wall
 * settings. A new file name is used because the old one is cached for a year.
 */
export async function rebuildWallImage(id: string, makeWall: (full: Blob) => Promise<Blob>): Promise<Photo> {
  const db = supabase();
  const files = db.storage.from(BUCKET);
  const { data: row, error: e0 } = await db.from("photos").select("full_path, thumb_path").eq("id", id).single();
  if (e0 || !row) throw new Error(e0?.message ?? "Photo not found");

  const res = await fetch(url(row.full_path));
  if (!res.ok) throw new Error("Couldn't load the full-size photo");
  const wall = await makeWall(await res.blob());

  const thumbKey = `${id}-${Date.now()}-thumb.jpg`;
  const up = await files.upload(thumbKey, wall, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (up.error) throw new Error(up.error.message);
  const { data, error } = await db.from("photos").update({ thumb_path: thumbKey }).eq("id", id).select("*");
  if (error || !data?.length) {
    await files.remove([thumbKey]);
    throw new Error(error?.message ?? "Not allowed or not found");
  }
  await files.remove([row.thumb_path]);
  return toPhoto(data[0] as Row);
}
