import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Curb Check",
    short_name: "Curb Check",
    description:
      "Map-first street parking for downtown Austin and Seattle Beta using public city traffic cameras.",
    start_url: "/",
    display: "standalone",
    background_color: "#f4eee4",
    theme_color: "#f4eee4",
    icons: [
      {
        src: "/logo-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/logo.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
