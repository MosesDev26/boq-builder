// Supabase Edge Function: parse-item
// Deploy with: supabase functions deploy parse-item
// Set the secret first: supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
//
// This function holds your Anthropic API key server-side so it is never
// exposed in the browser. The frontend calls this function instead of
// calling api.anthropic.com directly.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SYSTEM_PROMPT = `You are a quantity surveying assistant. Given a free-text construction item description, extract structured data. Respond ONLY with raw JSON, no markdown fences, no preamble. Schema:
{
  "item": string (cleaned-up item description),
  "method": "volume" | "area" | "length" | "count",
  "length_m": number or null,
  "width_m": number or null,
  "height_m": number or null,
  "count": number or null,
  "unit": "m³" | "m²" | "m" | "no",
  "section": "Substructure" | "Superstructure" | "Finishes" | "Roofing" | "Unclassified"
}
Pick "method" based on what's being measured: excavation/concrete/filling = volume (m³); walls/plaster/floor/roof/tiling = area (m²); skirting/edging = length (m); doors/windows/fittings = count (no).
If a dimension isn't mentioned, set it to null. If method is "count" and no number given, default count to 1.`;

Deno.serve(async (req) => {
  // CORS headers so your Vercel-hosted frontend can call this function
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  };

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { description } = await req.json();
    if (!description || typeof description !== "string") {
      return new Response(JSON.stringify({ error: "Missing 'description' string in request body." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) {
      return new Response(JSON.stringify({ error: "Server missing ANTHROPIC_API_KEY secret." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 1000,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: description }],
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      return new Response(JSON.stringify({ error: data }), {
        status: response.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const text = (data.content || []).map((b) => b.text || "").join("");
    const clean = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean);

    return new Response(JSON.stringify(parsed), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
