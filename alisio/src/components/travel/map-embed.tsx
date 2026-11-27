/** Mapa sem chave de API (OpenStreetMap). Coordenadas aproximadas do estabelecimento. */
export function MapEmbed({ lat, lng, label }: { lat: number; lng: number; label: string }) {
  const d = 0.01;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d}%2C${lat - d}%2C${lng + d}%2C${lat + d}&layer=mapnik&marker=${lat}%2C${lng}`;
  return (
    <section className="overflow-hidden rounded-panel border border-line bg-surface">
      <iframe title={`Mapa: ${label}`} src={src} className="h-72 w-full" loading="lazy" referrerPolicy="no-referrer" />
      <p className="px-4 py-2 text-xs text-fg-muted">
        <a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 underline">Abrir mapa ampliado</a> · © colaboradores do OpenStreetMap
      </p>
    </section>
  );
}
