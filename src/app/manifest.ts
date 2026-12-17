import type { MetadataRoute } from "next";

// Lets visitors add the site to their phone's home screen like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Smart Health Grid",
    short_name: "Health Grid",
    description: "Book a health centre appointment and find PHCs and CHCs near you.",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f8fb",
    theme_color: "#0b1f3a",
    icons: [
      { src: "/icon/192", sizes: "192x192", type: "image/png" },
      { src: "/icon/512", sizes: "512x512", type: "image/png" },
      { src: "/icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
