// Supabase > Edge Functions > staff-admin > Code mein ye poora code paste karke Deploy karein
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown) =>
  new Response(JSON.stringify(o), { status: 200, headers: { ...cors, "Content-Type": "application/json" } });
const lc = (s: unknown) => String(s || "").trim().toLowerCase();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Pehle login karein" });
    const { data: me } = await admin.from("staff").select("access,perms").eq("user_id", user.id).maybeSingle();
    if (!me) return json({ error: "Sirf staff ye kar sakta hai" });
    const isDev = me.access === "developer";
    const isOwner = isDev || me.access === "owner";
    const lvStaff = isOwner ? "edit" : ((me.perms && me.perms.staffmgr) || (me.access === "admin" ? "edit" : "none"));
    if (lvStaff !== "edit") return json({ error: "Staff manage karne ki permission nahi hai" });
    const levels = isDev ? ["owner", "admin", "teacher", "staff"] : isOwner ? ["admin", "teacher", "staff"] : ["teacher", "staff"];
    const b = await req.json();

    if (b.action === "create") {
      const email = lc(b.email), pw = String(b.password || "");
      if (!email.includes("@") || pw.length < 8) return json({ error: "Sahi Gmail aur 8+ akshar ka password daalein" });
      if (!levels.includes(b.access)) {
        return json({ error: b.access === "owner" ? "Owner sirf Developer bana sakta hai" : b.access === "admin" ? "Admin sirf Owner bana sakta hai" : "Access galat hai" });
      }
      const { data: cu, error: ce } = await admin.auth.admin.createUser({ email, password: pw, email_confirm: true });
      if (ce) return json({ error: ce.message });
      const { error: ie } = await admin.from("staff").insert({
        user_id: cu.user.id, email, name: b.name || "", post: b.post || "", access: b.access,
      });
      if (ie) { await admin.auth.admin.deleteUser(cu.user.id); return json({ error: ie.message }); }
      return json({ ok: true });
    }

    const { data: t } = await admin.from("staff").select("*").eq("user_id", b.user_id).maybeSingle();
    if (!t) return json({ error: "Staff nahi mila" });

    if (b.action === "make_owner") {
      if (!isOwner) return json({ error: "Sirf Owner ya Developer ye kar sakta hai" });
      if (t.user_id === user.id) return json({ error: "Aap pehle se Owner ya Developer hain" });
      if (t.access === "owner" || t.access === "developer") return json({ error: "Ye pehle se Owner ya Developer hai" });
      const r1 = await admin.from("staff").update({ access: "owner" }).eq("user_id", t.user_id);
      if (r1.error) return json({ error: r1.error.message });
      if (!isDev) await admin.from("staff").update({ access: "admin" }).eq("user_id", user.id);
      return json({ ok: true });
    }

    if (t.user_id === user.id) return json({ error: "Khud ko nahi badal sakte" });
    if (t.access === "developer") return json({ error: "Developer ko koi nahi badal sakta" });
    if (t.access === "owner" && !isDev) return json({ error: "Owner ko sirf Developer badal sakta hai" });
    if (t.access === "admin" && !isOwner) return json({ error: "Admin ko sirf Owner ya Developer badal sakta hai" });

    if (b.action === "update") {
      const patch: Record<string, string> = {};
      if (b.access) {
        if (!levels.includes(b.access)) {
          return json({ error: b.access === "owner" ? "Owner sirf Developer bana sakta hai" : b.access === "admin" ? "Admin sirf Owner bana sakta hai" : "Access galat hai" });
        }
        patch.access = b.access;
      }
      if (b.name !== undefined) patch.name = b.name;
      if (b.post !== undefined) patch.post = b.post;
      if (Object.keys(patch).length) {
        const r = await admin.from("staff").update(patch).eq("user_id", t.user_id);
        if (r.error) return json({ error: r.error.message });
      }
      if (b.password) {
        if (String(b.password).length < 8) return json({ error: "Password 8+ akshar ka rakhein" });
        const r = await admin.auth.admin.updateUserById(t.user_id, { password: String(b.password) });
        if (r.error) return json({ error: r.error.message });
      }
      return json({ ok: true });
    }

    if (b.action === "remove") {
      const r = await admin.auth.admin.deleteUser(t.user_id);
      if (r.error) return json({ error: r.error.message });
      return json({ ok: true });
    }
    return json({ error: "Unknown action" });
  } catch (e) {
    return json({ error: String((e as Error).message || e) });
  }
});
