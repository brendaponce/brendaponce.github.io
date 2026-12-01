import { supabase } from "./supabase-browser";

export interface Message {
  id: string;
  createdAt: string;
  name: string;
  email: string;
  message: string;
  isRead: boolean;
}

interface Row {
  id: string;
  created_at: string;
  name: string;
  email: string;
  message: string;
  is_read: boolean;
}
const fromRow = (r: Row): Message => ({ id: r.id, createdAt: r.created_at, name: r.name, email: r.email, message: r.message, isRead: r.is_read });

/** Anyone: send a message. Returns "rate_limited" when too many were sent recently. */
export async function sendMessage(m: { name: string; email: string; message: string }): Promise<"ok" | "rate_limited" | "error"> {
  const { error } = await supabase()
    .from("messages")
    .insert({ name: m.name.trim().slice(0, 100), email: m.email.trim().slice(0, 200), message: m.message.trim().slice(0, 5000) });
  if (!error) return "ok";
  return error.message.includes("rate_limited") ? "rate_limited" : "error";
}

/** Admin only (the database refuses anyone else). */
export async function listMessages(): Promise<Message[]> {
  const { data, error } = await supabase().from("messages").select("*").order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as Row[]).map(fromRow);
}

export async function setRead(id: string, isRead: boolean): Promise<void> {
  const { error } = await supabase().from("messages").update({ is_read: isRead }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteMessage(id: string): Promise<void> {
  const { error } = await supabase().from("messages").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
