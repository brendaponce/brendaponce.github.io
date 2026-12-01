// Emails the site owner when someone sends a message through the contact form.
//
// Triggered by a Supabase Database Webhook (INSERT on public.messages). Secrets it needs
// (Dashboard → Edge Functions → Secrets), none of them are in the website code:
//   RESEND_API_KEY   – from resend.com
//   NOTIFY_EMAIL     – where alerts go (your inbox)
//   WEBHOOK_SECRET   – any long random string; the webhook sends it in the x-webhook-secret header
//   FROM_EMAIL       – optional; defaults to Resend's shared test sender
//
// Deploy with "Verify JWT" turned OFF (the webhook is not a signed-in user); the secret header
// is what keeps strangers from using this function to send you email.

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const secret = Deno.env.get("WEBHOOK_SECRET");
  if (!secret || req.headers.get("x-webhook-secret") !== secret) {
    return new Response("unauthorized", { status: 401 });
  }

  const apiKey = Deno.env.get("RESEND_API_KEY");
  const to = Deno.env.get("NOTIFY_EMAIL");
  if (!apiKey || !to) return new Response("not configured", { status: 500 });

  let payload: { type?: string; record?: { name?: string; email?: string; message?: string } };
  try {
    payload = await req.json();
  } catch {
    return new Response("bad request", { status: 400 });
  }
  if (payload.type !== "INSERT" || !payload.record) return new Response("ignored", { status: 200 });

  const { name = "", email = "", message = "" } = payload.record;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("FROM_EMAIL") ?? "Contact form <onboarding@resend.dev>",
      to: [to],
      reply_to: email, // hitting Reply in your mail app answers the visitor
      subject: `New message from ${name.slice(0, 80)}`,
      html: `<p><strong>${esc(name)}</strong> &lt;${esc(email)}&gt;</p>
             <p style="white-space:pre-wrap">${esc(message)}</p>
             <hr><p style="color:#888;font-size:12px">Sent from the contact form. Reply to this email to answer them.</p>`,
    }),
  });

  if (!res.ok) {
    console.error("resend failed", res.status, await res.text());
    return new Response("email failed", { status: 502 });
  }
  return new Response("sent", { status: 200 });
});
