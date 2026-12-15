import type { MetadataRoute } from "next";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  let appName = "Oráculo Virtual";
  let subtitle = "Inteligência Doutrinária";
  let primaryColor = "#4f8cff";

  try {
    const res = await fetch(`${API_BASE}/v1/public/branding`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const data = await res.json();
      appName = data.white_label?.app_name ?? appName;
      subtitle = data.white_label?.subtitle ?? subtitle;
      primaryColor = data.white_label?.primary_color ?? primaryColor;
    }
  } catch {
    // Fallback offline/build-time
  }

  return {
    name: appName,
    short_name: appName,
    description: subtitle,
    start_url: "/",
    display: "standalone",
    background_color: "#0d0f14",
    theme_color: primaryColor,
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
