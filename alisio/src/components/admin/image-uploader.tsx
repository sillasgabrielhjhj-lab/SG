"use client";

import { useState } from "react";
import { inputClass, labelClass } from "@/components/forms/action-form";

/** Campo de URL de imagem com envio opcional (otimizada para WebP no servidor). */
export function ImageUploader({ name, label, value }: { name: string; label: string; value?: string | null }) {
  const [url, setUrl] = useState(value ?? "");
  const [status, setStatus] = useState<string | null>(null);
  return (
    <div className={labelClass}>
      <span>{label}</span>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <input name={name} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… ou envie um arquivo" className={`${inputClass} flex-1`} />
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="Enviar imagem"
          className="text-xs"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setStatus("Enviando…");
            const fd = new FormData();
            fd.append("file", file);
            const r = await fetch("/api/admin/uploads", { method: "POST", body: fd });
            const d = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
            if (r.ok && d.url) {
              setUrl(d.url);
              setStatus("Imagem enviada.");
            } else setStatus(d.error ?? "Falha no envio.");
          }}
        />
      </div>
      {url ? <img src={url} alt="" className="mt-2 h-24 rounded-card object-cover" /> : null}
      {status ? <span className="font-normal text-fg-muted">{status}</span> : null}
    </div>
  );
}
