import { ImageResponse } from "next/og";

export const alt = "Alísio — passagens, hotéis e pacotes de viagem";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: 72, color: "white", background: "linear-gradient(160deg,#0d1f3c,#1f4a8a 60%,#2f5fa8)" }}>
        <div style={{ display: "flex", fontSize: 34, color: "#ffc2a6", letterSpacing: 4 }}>AGÊNCIA DE VIAGENS DIGITAL</div>
        <div style={{ display: "flex", fontSize: 96, fontWeight: 700, marginTop: 12 }}>alísio.</div>
        <div style={{ display: "flex", fontSize: 38, marginTop: 16, opacity: 0.9 }}>Passagens, hospedagens, pacotes e experiências em um só carrinho.</div>
      </div>
    ),
    size,
  );
}
