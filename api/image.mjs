const MODEL = "gemini-3.1-flash-lite-image";
const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS = 3;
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

function sameOrigin(request, url) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === url.host; }
  catch { return false; }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const enabled = process.env.VANTA_ENABLE_IMAGE_GENERATION === "true";
    const hasKey = Boolean(process.env.GEMINI_API_KEY);

    if (request.method === "GET") {
      return json(200, {
        ok: true,
        service: "VANTA image generation",
        model: MODEL,
        enabled: enabled && hasKey,
        reason: !enabled
          ? "Image generation is locked until the owner explicitly enables paid API usage."
          : !hasKey
            ? "GEMINI_API_KEY is not configured."
            : null
      });
    }

    if (request.method !== "POST") {
      return json(405, { error: "Use POST to generate an image." });
    }

    if (!sameOrigin(request, url)) {
      return json(403, { error: "This request did not come from the VANTA website." });
    }

    if (!enabled) {
      return json(403, {
        error: "Image generation is not activated. The owner must first approve possible API charges and enable it in Vercel."
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return json(503, { error: "The Gemini API key is missing from Vercel environment variables." });
    }

    const ip = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    const now = Date.now();
    const recent = (recentRequests.get(ip) || []).filter(time => now - time < WINDOW_MS);
    if (recent.length >= MAX_REQUESTS) {
      return json(429, { error: "You've reached the image test limit. Please wait one minute." });
    }

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 8000) return json(413, { error: "That prompt is too large." });
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "Please send a valid request." });
    }

    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (body.consent !== true) {
      return json(400, { error: "Please confirm the image-generation data and cost notice." });
    }
    if (prompt.length < 8 || prompt.length > 2000) {
      return json(400, { error: "Your image description must be between 8 and 2,000 characters." });
    }

    recent.push(now);
    recentRequests.set(ip, recent);

    try {
      const upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              responseModalities: ["TEXT", "IMAGE"],
              imageConfig: { aspectRatio: "1:1", imageSize: "1K" }
            }
          }),
          signal: AbortSignal.timeout(90000)
        }
      );

      if (!upstream.ok) {
        const detail = (await upstream.text()).slice(0, 500);
        console.error("VANTA Gemini image API error", upstream.status, detail);
        if (upstream.status === 429) {
          return json(503, { error: "Google's image service is busy or the API quota has been reached. Please try again later." });
        }
        if (upstream.status === 401 || upstream.status === 403) {
          return json(503, { error: "Google rejected the API key or this model is not enabled for the key." });
        }
        return json(502, { error: `Google image generation returned HTTP ${upstream.status}. Please check the Gemini API project and billing settings.` });
      }

      const data = await upstream.json();
      const parts = data?.candidates?.flatMap(candidate => candidate?.content?.parts || []) || [];
      const imagePart = parts.find(part => part?.inlineData?.data && part?.inlineData?.mimeType);
      if (!imagePart) {
        const message = parts.find(part => typeof part?.text === "string")?.text;
        return json(502, {
          error: message || "The image model returned no image. Please revise the description and try again."
        });
      }

      return json(200, {
        image: `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`,
        model: MODEL,
        text: parts.find(part => typeof part?.text === "string")?.text || null
      });
    } catch (error) {
      console.error("VANTA image generation failed", error?.name || "Error");
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      return json(502, {
        error: timedOut
          ? "Image generation took too long. Please try again."
          : "VANTA could not reach Google's image service. Please try again later."
      });
    }
  }
};
