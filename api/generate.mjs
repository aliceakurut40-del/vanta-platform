const MODEL = "nvidia/nemotron-3.5-lightning-free";
const WINDOW_MS = 5 * 60 * 1000;
const MAX_REQUESTS = 5;
const recentRequests = new Map();

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/api/generate") {
      return json(200, { ok: true, service: "VANTA AI endpoint", model: MODEL });
    }
    if (request.method !== "POST") return json(405, { error: "Use POST for AI generation." });

    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== url.host) {
      console.warn("VANTA AI rejected cross-origin request");
      return json(403, { error: "This request did not come from the VANTA website." });
    }

    const ip = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    const now = Date.now();
    const recent = (recentRequests.get(ip) || []).filter(time => now - time < WINDOW_MS);
    if (recent.length >= MAX_REQUESTS) return json(429, { error: "You've reached the short-term test limit. Please wait a few minutes." });

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 12000) return json(413, { error: "That request is too large." });
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "Please send a valid request." });
    }

    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (body.consent !== true) return json(400, { error: "Please accept the AI data-use notice before generating." });
    if (prompt.length < 3 || prompt.length > 4000) return json(400, { error: "Your prompt must be between 3 and 4,000 characters." });

    const token = request.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN || process.env.AI_GATEWAY_API_KEY;
    if (!token) {
      console.error("VANTA AI: no Gateway credential was provided to the function");
      return json(503, { error: "Vercel did not provide an AI Gateway credential to this function. The AI service is not connected yet." });
    }

    recent.push(now);
    recentRequests.set(ip, recent);
    console.info("VANTA AI request received; credential present; sending to Gateway");

    try {
      const upstream = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            { role: "system", content: "You are VANTA AI, a thoughtful, capable creative partner. Produce original, practical, high-quality work. Deliver complete useful results, not generic filler. Be clear, structured and honest. Never claim actions or access you do not have. Never ask for passwords, payment-card details, private security codes or unnecessary sensitive personal information." },
            { role: "user", content: prompt }
          ],
          temperature: 0.65,
          max_tokens: 1400
        }),
        signal: AbortSignal.timeout(30000)
      });

      if (!upstream.ok) {
        const detail = (await upstream.text()).slice(0, 700);
        console.error("VANTA AI Gateway returned status", upstream.status, detail);
        if (upstream.status === 429) return json(503, { error: "The free AI model is busy or temporarily rate-limited. Please try again shortly." });
        if (upstream.status === 401 || upstream.status === 403) return json(503, { error: "AI Gateway authentication was rejected. No result was generated." });
        return json(502, { error: `AI Gateway returned an error (HTTP ${upstream.status}). ${detail || "Please try again later."}` });
      }

      const data = await upstream.json();
      const message = data?.choices?.[0]?.message?.content;
      const resultText = typeof message === "string" ? message : Array.isArray(message) ? message.map(part => part?.text || "").join("\n").trim() : "";
      if (!resultText) {
        console.error("VANTA AI Gateway returned no message content");
        return json(502, { error: "The AI model returned an empty response." });
      }
      console.info("VANTA AI generation completed successfully");
      return json(200, { text: resultText, model: MODEL, usage: data.usage ? { total_tokens: data.usage.total_tokens } : null });
    } catch (error) {
      console.error("VANTA AI request failed:", error?.name || "Error", error?.message || "unknown");
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      return json(502, { error: timedOut ? "The AI request took too long. Please try again." : "The AI service could not be reached. Please try again later." });
    }
  }
};
