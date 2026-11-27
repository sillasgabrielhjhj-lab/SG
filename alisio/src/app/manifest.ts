import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return { name: "Alísio — agência de viagens", short_name: "Alísio", start_url: "/", display: "standalone", background_color: "#f6f8fc", theme_color: "#13294b", lang: "pt-BR", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }] };
}
