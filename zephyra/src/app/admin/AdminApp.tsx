"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getSettings, listPhotos } from "@/lib/photos-client";
import { isAdmin, supabase, supabaseConfigured } from "@/lib/supabase-browser";
import type { Photo, Socials } from "@/lib/types";
import AdminClient from "./AdminClient";
import LoginForm from "./LoginForm";

type State =
  | { kind: "loading" }
  | { kind: "signedOut" }
  | { kind: "notAdmin" }
  | { kind: "error"; text: string }
  | { kind: "ready"; photos: Photo[]; socials: Socials };

function Card({ children }: { children: React.ReactNode }) {
  return (
    <main className="adm adm-center">
      <div className="adm-card">
        <Link href="/" className="adm-blogo big" aria-label="Brenda Ponce, home">
          <span className="s">Brenda</span>
          <span className="b">Ponce</span>
        </Link>
        {children}
      </div>
      <Link href="/" className="adm-back">← Back to site</Link>
    </main>
  );
}

/** Decides what /admin shows: sign-in, "not an admin", or the real admin once Supabase confirms who you are. */
export default function AdminApp() {
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    try {
      const { data } = await supabase().auth.getSession();
      if (!data.session) return setState({ kind: "signedOut" });
      if (!(await isAdmin())) return setState({ kind: "notAdmin" });
      const [photos, settings] = await Promise.all([listPhotos(), getSettings()]);
      setState({ kind: "ready", photos, socials: settings.socials });
    } catch (e) {
      setState({ kind: "error", text: e instanceof Error ? e.message : "Something went wrong." });
    }
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) return;
    load();
    // Re-check whenever the user signs in or out (also keeps tabs in sync).
    const { data: sub } = supabase().auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") load();
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const signOut = useCallback(async () => {
    await supabase().auth.signOut();
  }, []);

  if (!supabaseConfigured) {
    return <Card><p className="adm-alert">Supabase isn’t configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (see .env.example).</p></Card>;
  }
  switch (state.kind) {
    case "loading":
      return <Card><p className="adm-sub">Loading…</p></Card>;
    case "signedOut":
      return <Card><LoginForm /></Card>;
    case "notAdmin":
      return (
        <Card>
          <p className="adm-alert">This account isn’t an admin of this site.</p>
          <button className="adm-btn block" onClick={signOut}>Sign out</button>
        </Card>
      );
    case "error":
      return (
        <Card>
          <p className="adm-alert">{state.text}</p>
          <button className="adm-btn block" onClick={signOut}>Sign out</button>
        </Card>
      );
    case "ready":
      return <AdminClient initial={state.photos} socials={state.socials} onSignOut={signOut} />;
  }
}
