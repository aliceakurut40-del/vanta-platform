const MODEL = "@cf/black-forest-labs/flux-1-schnell";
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
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;
    const configured = Boolean(accountId && apiToken);

    if (request.method === "GET") {
      return json(200, {
        ok: true,
        service: "VANTA image generation",
        model: MODEL,
        enabled: enabled && configured,
        reason: !enabled
          ? "Image generation is locked until the owner enables the Cloudflare free-tier integration."
          : !configured
            ? "Cloudflare account credentials are not configured in Vercel."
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
      return json(403, { error: "Image generation is locked until the owner enables the Cloudflare integration." });
    }
    if (!configured) {
      return json(503, { error: "Cloudflare credentials are missing from Vercel environment variables." });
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
      return json(400, { error: "Please confirm the image data-use notice." });
    }
    if (prompt.length < 8 || prompt.length > 2000) {
      return json(400, { error: "Your image description must be between 8 and 2,000 characters." });
    }

    recent.push(now);
    recentRequests.set(ip, recent);

    try {
      const upstream = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${MODEL}`,
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${apiToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ prompt, steps: 4 }),
          signal: AbortSignal.timeout(90000)
        }
      );

      if (!upstream.ok) {
        const detail = (await upstream.text()).slice(0, 400);
        console.error("VANTA Cloudflare image API error", upstream.status, detail);
        if (upstream.status === 401 || upstream.status === 403) {
          return json(503, { error: "Cloudflare rejected the API token or it lacks Workers AI permissions." });
        }
        if (upstream.status === 429) {
          return json(429, { error: "The Cloudflare daily free allowance or request limit has been reached. Try again after the daily reset." });
        }
        return json(502, { error: `Cloudflare image generation returned HTTP ${upstream.status}.` });
      }

      const contentType = upstream.headers.get("content-type") || "";
      let imageBase64 = "";
      let mimeType = "image/jpeg";

      if (contentType.includes("application/json")) {
        const data = await upstream.json();
        imageBase64 = data?.result?.image || data?.image || "";
        if (data?.success === false) {
          return json(502, { error: "Cloudflare could not generate this image. Please revise the prompt." });
        }
      } else if (contentType.startsWith("image/")) {
        const bytes = new Uint8Array(await upstream.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        imageBase64 = btoa(binary);
        mimeType = contentType.split(";")[0];
      }

      if (!imageBase64) {
        return json(502, { error: "Cloudflare returned no image. Please try again." });
      }

      return json(200, {
        image: `data:${mimeType};base64,${imageBase64}`,
        model: MODEL
      });
    } catch (error) {
      console.error("VANTA Cloudflare image generation failed", error?.name || "Error");
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      return json(502, {
        error: timedOut
          ? "Image generation took too long. Please try again."
          : "VANTA could not reach Cloudflare's image service. Please try again later."
      });
    }
  }
};
