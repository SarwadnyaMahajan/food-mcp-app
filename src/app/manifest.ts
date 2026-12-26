import type { MetadataRoute } from "next";

/** Lets a phone or laptop install Genie and open it without the browser around it. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Twiggy Genie", short_name: "Genie", description: "Say what you feel like eating. Genie orders only after you say yes.",
    id: "/", start_url: "/", display: "standalone", background_color: "#efeae2", theme_color: "#008069",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
