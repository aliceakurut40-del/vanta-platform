const MODEL = "nvidia/nemotron-3.5-lightning-free";
const WINDOW_MS = 5 * 60 * 1000;
const MAX_REQUESTS = 5;
const recentRequests = new Map();

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export default {
  async fetch(request) {
    if (request.method !== "POST") {
      return json(405, { error: "Use POST for AI generation." });
    }

    const origin = request.headers.get("origin");
    const host = new URL(request.url).host;
    if (!origin || new URL(origin).host !== host) {
      return json(403, { error: "This request did not come from the VANTA website." });
    }

    const ip = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    const now = Date.now();
    const recent = (recentRequests.get(ip) || []).filter((time) => now - time < WINDOW_MS);
    if (recent.length >= MAX_REQUESTS) {
      return json(429, { error: "You've reached the short-term test limit. Please wait a few minutes." });
    }

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 12000) return json(413, { error: "That request is too large." });
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "Please send a valid request." });
    }

    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (body.consent !== true) {
      return json(400, { error: "Please accept the AI data-use notice before generating." });
    }
    if (prompt.length < 3 || prompt.length > 4000) {
      return json(400, { error: "Your prompt must be between 3 and 4,000 characters." });
    }

    // Vercel injects the short-lived project OIDC token into this request header.
    // A manually configured Gateway key remains an optional fallback.
    const token = request.headers.get("x-vercel-oidc-token")
      || process.env.VERCEL_OIDC_TOKEN
      || process.env.AI_GATEWAY_API_KEY;
    if (!token) {
      return json(503, { error: "Vercel has not supplied an AI Gateway identity to this function yet. Please try again after the deployment finishes." });
    }

    recent.push(now);
    recentRequests.set(ip, recent);

    try {
      const upstream = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            {
              role: "system",
              content: "You are VANTA AI, a thoughtful, capable creative partner. Help the user produce original, practical, high-quality work. Understand the requested format and deliver a complete useful result, not generic filler. Be clear, structured and honest. Do not claim to have performed actions or accessed information you have not. If a request needs current facts, say when you cannot verify them. Never ask for passwords, payment-card details, private security codes or unnecessary sensitive personal information."
            },
            { role: "user", content: prompt }
          ],
          temperature: 0.65,
          max_tokens: 1400
        }),
        signal: AbortSignal.timeout(30000)
      });

      if (!upstream.ok) {
        if (upstream.status === 429) return json(503, { error: "The free AI model is busy or temporarily rate-limited. Please try again shortly." });
        if (upstream.status === 401 || upstream.status === 403) return json(503, { error: "Secure AI authentication failed. No result was generated." });
        return json(502, { error: "The AI provider could not complete the request. Please try again later." });
      }

      const data = await upstream.json();
      const message = data?.choices?.[0]?.message?.content;
      const text = typeof message === "string"
        ? message
        : Array.isArray(message)
          ? message.map((part) => part?.text || "").join("\n").trim()
          : "";

      if (!text) return json(502, { error: "The AI model returned an empty response. Please try again." });
      return json(200, {
        text,
        model: MODEL,
        usage: data.usage ? { total_tokens: data.usage.total_tokens } : null
      });
    } catch (error) {
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      return json(502, { error: timedOut ? "The AI request took too long. Please try again." : "The AI service is temporarily unavailable." });
    }
  }
};
