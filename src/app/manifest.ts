import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BetiMusic",
    short_name: "BetiMusic",
    description: "Personal coastal music player streaming from your Google Drive.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0A131F",
    theme_color: "#0A131F",
    icons: [
      {
        src: "/icons/betimusic-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/betimusic-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/betimusic-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
