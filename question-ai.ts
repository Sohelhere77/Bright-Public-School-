// Supabase > Edge Functions > Deploy a new function > naam: question-ai  (code yahi paste karein)
// Secrets mein ANTHROPIC_API_KEY daalna zaroori hai (Edge Functions > Secrets).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown) =>
  new Response(JSON.stringify(o), { status: 200, headers: { ...cors, "Content-Type": "application/json" } });

const SHAPE: Record<string, string> = {
  mcq: '[{"q":"question text","options":["option 1","option 2","option 3","option 4"],"answer":0}]  (answer = index 0-3 of the correct option)',
  fill: '[{"q":"sentence with ____ for the blank","answer":"the missing word"}]',
  tf: '[{"q":"a statement","answer":true}]  (answer is true or false)',
  match: '[{"pairs":[["left item","matching right item"]]}]  (ONE object only, containing exactly COUNT pairs)',
  vshort: '[{"q":"question text","answer":"one word or one short sentence"}]',
  short: '[{"q":"question text","answer":"short model answer in 2-3 lines"}]',
  long: '[{"q":"question text","answer":"model answer points"}]',
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Pehle login karein" });
    const { data: me } = await admin.from("staff").select("access").eq("user_id", user.id).maybeSingle();
    if (!me) return json({ error: "Sirf staff ye kar sakta hai" });

    const KEY = Deno.env.get("ANTHROPIC_API_KEY");
    if (!KEY) return json({ error: "ANTHROPIC_API_KEY secret set nahi hai (Supabase > Edge Functions > Secrets)" });

    const b = await req.json();
    const type = String(b.type || "");
    if (!SHAPE[type]) return json({ error: "Is type ke liye AI available nahi hai" });
    const count = Math.max(1, Math.min(20, parseInt(b.count) || 5));
    const lang = b.lang === "hi" ? "Hindi (Devanagari script)" : "English";
    const diff = ["easy", "medium", "hard"].includes(b.diff) ? b.diff : "easy";
    const topic = String(b.topic || "").slice(0, 200);

    const prompt =
      `Class: ${String(b.cls || "").slice(0, 30)} (CBSE / NCERT level, school in India)\n` +
      `Subject: ${String(b.subject || "").slice(0, 60)}\n` +
      `Topic / chapter: ${topic || "any important topic from the usual syllabus of this class"}\n` +
      `Question type: ${type}\nHow many: ${count}\nDifficulty: ${diff}\nLanguage: ${lang}\n\n` +
      `Return ONLY a JSON array in exactly this shape (no markdown, no commentary):\n${SHAPE[type].replace("COUNT", String(count))}\n` +
      `Rules: age-appropriate wording, factually correct, no repeated questions, write maths as plain text (like 12 + 7 = ?).` +
      (type === "match" ? "" : ` Produce exactly ${count} items.`);

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: Deno.env.get("AI_MODEL") || "claude-haiku-5-5",
        max_tokens: 4000,
        system: "You are an experienced Indian school teacher who writes accurate question papers for Nursery to Class 5. Output valid JSON only.",
        messages: [{ role: "user", content: prompt }],
      }),
    });
    const j = await r.json();
    if (!r.ok) return json({ error: "AI error: " + (j?.error?.message || r.status) });
    const text = (j.content || []).map((c: { text?: string }) => c.text || "").join("");
    const s = text.indexOf("["), e = text.lastIndexOf("]");
    if (s < 0 || e < 0) return json({ error: "AI ka jawab samajh nahi aaya, dobara try karein" });
    let items: unknown;
    try { items = JSON.parse(text.slice(s, e + 1)); } catch { return json({ error: "AI ka jawab samajh nahi aaya, dobara try karein" }); }
    if (!Array.isArray(items) || !items.length) return json({ error: "AI se question nahi mile, dobara try karein" });
    return json({ items: items.slice(0, 25) });
  } catch (e) {
    return json({ error: String((e as Error).message || e) });
  }
});
