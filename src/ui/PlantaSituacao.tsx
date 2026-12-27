import { useMemo } from "react";
import qrcode from "qrcode-generator";
import type { LatLng, Ponto, Projeto } from "../domain/model";
import { ehTipoExistente } from "../domain/model";
import { trechoEhExistente } from "../domain/trechos";
import { linkMapa, projecaoLocal, type GeometriaPlanta } from "../domain/situacao";
import { cardeal } from "./FolhaCalculo";
import { paraUtm } from "../geo/utm";
import { ESRI_MAXZOOM } from "../config";

/**
 * Planta de situação (inset com satélite + rede nova em vermelho, centrada no
 * ponto de referência) e QR code de localização (link do Google Maps).
 */

// ── QR code ────────────────────────────────────────────────────────────────

/** QR em SVG (retângulos por sequência de módulos escuros). `lado` em mm, com margem branca de 2 módulos. */
export function QrSvg({ texto, x, y, lado }: { texto: string; x: number; y: number; lado: number }) {
  const { n, runs } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(texto);
    qr.make();
    const n = qr.getModuleCount();
    const runs: [number, number, number][] = []; // linha, coluna inicial, comprimento
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (!qr.isDark(r, c)) { c++; continue; }
        let k = c;
        while (k < n && qr.isDark(r, k)) k++;
        runs.push([r, c, k - c]);
        c = k;
      }
    }
    return { n, runs };
  }, [texto]);
  const m = lado / (n + 4); // mm por módulo
  return (
    <g data-camada="MF_QR">
      <rect x={x} y={y} width={lado} height={lado} fill="#fff" stroke="none" />
      {runs.map(([r, c, len], i) => (
        <rect key={i} x={x + (c + 2) * m} y={y + (r + 2) * m} width={len * m} height={m} fill="#000" stroke="none" />
      ))}
    </g>
  );
}

// ── Planta de situação ────────────────────────────────────────────────────

export const PLANTA_LADO = 46; // mm (inset quadrado)
/** Altura total do bloco (título + inset + legenda), mm. */
export const PLANTA_H = 5 + PLANTA_LADO + 11;

/** Tiles de satélite que cobrem o quadrado de ±R em volta de `ref`. Coordenadas em mm dentro do inset. */
type Fundo = "satelite" | "hibrido" | "ruas";
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const CAMADAS: Record<Fundo, { id: string; caminho: string }[]> = {
  satelite: [{ id: "img", caminho: "World_Imagery" }],
  // híbrido = satélite + ruas/rodovias + nomes de cidades, bairros e limites (como o mapa da tela)
  hibrido: [
    { id: "img", caminho: "World_Imagery" },
    { id: "via", caminho: "Reference/World_Transportation" },
    { id: "nom", caminho: "Reference/World_Boundaries_and_Places" },
  ],
  ruas: [{ id: "rua", caminho: "World_Street_Map" }],
};

function tilesInset(ref: LatLng, raioM: number, lado: number, fundo: Fundo = "hibrido") {
  const cosL = Math.cos((ref.lat * Math.PI) / 180);
  const mpp = (2 * raioM) / (lado * 6); // ~6 px por mm
  const zIdeal = Math.round(Math.log2((156543.03 * cosL) / mpp));
  const z = Math.max(8, Math.min(ESRI_MAXZOOM, zIdeal));
  const n = 2 ** z;
  const lng2x = (lng: number) => ((lng + 180) / 360) * n;
  const lat2y = (lat: number) => {
    const r = (lat * Math.PI) / 180;
    return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  };
  const x2lng = (x: number) => (x / n) * 360 - 180;
  const y2lat = (y: number) => (180 / Math.PI) * Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  const dLat = raioM / 110574, dLng = raioM / (111320 * cosL);
  const x0 = Math.floor(lng2x(ref.lng - dLng)), x1 = Math.floor(lng2x(ref.lng + dLng));
  const y0 = Math.floor(lat2y(ref.lat + dLat)), y1 = Math.floor(lat2y(ref.lat - dLat));
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 36) return [];
  const f = projecaoLocal(ref);
  const k = lado / (2 * raioM);
  const mm = (c: LatLng): [number, number] => {
    const q = f(c);
    return [lado / 2 + q.x * k, lado / 2 - q.y * k];
  };
  const out: { key: string; url: string; x: number; y: number; w: number; h: number }[] = [];
  for (let tx = x0; tx <= x1; tx++) {
    for (let ty = y0; ty <= y1; ty++) {
      const [ax, ay] = mm({ lat: y2lat(ty), lng: x2lng(tx) });
      const [bx, by] = mm({ lat: y2lat(ty + 1), lng: x2lng(tx + 1) });
      for (const c of CAMADAS[fundo]) {
        out.push({
          key: `${c.id}-${z}-${tx}-${ty}`,
          url: `${ESRI}/${c.caminho}/MapServer/tile/${z}/${ty}/${tx}`,
          x: ax, y: ay, w: bx - ax + 0.3, h: by - ay + 0.3,
        });
      }
    }
  }
  return out;
}

/** Passo redondo da barra de escala do inset (m) que cabe em ~40% do lado. */
function passoBarraM(raioM: number): number {
  const alvo = raioM * 2 * 0.4;
  const pot = 10 ** Math.floor(Math.log10(alvo));
  for (const m of [5, 2, 1]) if (m * pot <= alvo) return m * pot;
  return pot;
}

export function PlantaSituacao({
  x, y, w, projeto, destinoPt, geo,
}: {
  x: number; y: number; w: number; projeto: Projeto; destinoPt: Ponto; geo: GeometriaPlanta;
}) {
  const lado = PLANTA_LADO;
  const raioM = geo.raioM;
  const ix = x + 3, iy = y + 5; // canto do inset
  const k = lado / (2 * raioM);
  const f = useMemo(() => projecaoLocal(geo.centro), [geo.centro]);
  const mm = (c: LatLng): [number, number] => {
    const q = f(c);
    return [ix + lado / 2 + q.x * k, iy + lado / 2 - q.y * k];
  };
  const fundo: Fundo = projeto.meta.dadosPrancha?.situacao?.fundo ?? "hibrido";
  const tiles = useMemo(() => tilesInset(geo.centro, raioM, lado, fundo), [geo.centro, raioM, lado, fundo]);
  const porId = useMemo(() => new Map(projeto.pontos.map((p) => [p.id, p])), [projeto]);
  const utm = useMemo(() => paraUtm(geo.destino), [geo.destino]);
  const passo = passoBarraM(raioM);
  const barra = passo * k;
  const idClip = "clip-planta-situacao";
  const rotDestino = destinoPt.numero ? "P" + destinoPt.numero : "ponto";
  const qx = x + w - 3 - 22;
  const [dx, dy] = mm(geo.destino);
  const ref = geo.referencia;
  const [rx, ry] = ref ? mm(ref) : [0, 0];
  const rotaPts: [number, number][] = (geo.rota?.pts ?? []).map(([la, ln]) => mm({ lat: la, lng: ln }));

  const linhas: { id: string; pts: [number, number][]; existente: boolean }[] = projeto.trechos.flatMap((t) => {
    const geoT: LatLng[] | undefined =
      t.caminho && t.caminho.length > 1
        ? t.caminho
        : ([t.dePontoId && porId.get(t.dePontoId)?.wgs84, t.aPontoId && porId.get(t.aPontoId)?.wgs84].filter(Boolean) as LatLng[]);
    if (!geoT || geoT.length < 2) return [];
    return [{ id: t.id, pts: geoT.map(mm), existente: trechoEhExistente(t, porId) }];
  });
  const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2).replace(".", ",")} km` : `${Math.round(m)} m`);
  // Rótulo do marco: do lado oposto ao destino, sem sair do quadro
  const rotRefAncora = rx > ix + lado / 2 ? "end" : "start";
  const nomeRef = (ref?.nome || "Ponto de referência").slice(0, 26);

  return (
    <g data-camada="MF_PLANTA_SITUACAO">
      <text x={x + 3} y={y + 3.4} fontSize={2.4} fontWeight="bold" fill="#000">PLANTA DE SITUAÇÃO</text>
      <defs>
        <clipPath id={idClip}>
          <rect x={ix} y={iy} width={lado} height={lado} />
        </clipPath>
      </defs>
      <rect x={ix} y={iy} width={lado} height={lado} fill="#e6e6e0" stroke="none" />
      <g clipPath={`url(#${idClip})`}>
        <g transform={`translate(${ix}, ${iy})`}>
          {tiles.map((t) => (
            <image key={t.key} href={t.url} x={t.x} y={t.y} width={t.w} height={t.h} preserveAspectRatio="none" />
          ))}
        </g>
        {/* rede existente: branco fino; rede nova: vermelho */}
        {linhas.filter((l) => l.existente).map((l) => (
          <polyline key={l.id} points={l.pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="#fff" strokeWidth={0.3} />
        ))}
        {linhas.filter((l) => !l.existente).map((l) => (
          <polyline key={l.id} points={l.pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="#e01818" strokeWidth={0.6} />
        ))}
        {projeto.pontos.map((p) => {
          const [px, py] = mm(p.wgs84);
          if (px < ix - 2 || px > ix + lado + 2 || py < iy - 2 || py > iy + lado + 2) return null;
          return ehTipoExistente(p.tipo)
            ? <circle key={p.id} cx={px} cy={py} r={0.45} fill="#fff" stroke="#000" strokeWidth={0.12} />
            : <circle key={p.id} cx={px} cy={py} r={0.55} fill="#e01818" stroke="#fff" strokeWidth={0.12} />;
        })}
        {/* trajeto marco → ponto do projeto */}
        {ref && (
          <g>
            {geo.rota ? (
              <g>
                {/* rota pelas ruas: contorno preto + linha amarela; ligações marco→início e fim→obra tracejadas */}
                <polyline points={rotaPts.map((q) => q.join(",")).join(" ")} fill="none" stroke="#000" strokeWidth={1.4} strokeLinejoin="round" />
                <polyline points={rotaPts.map((q) => q.join(",")).join(" ")} fill="none" stroke="#ffe600" strokeWidth={0.8} strokeLinejoin="round" />
                <line x1={rx} y1={ry} x2={rotaPts[0][0]} y2={rotaPts[0][1]} stroke="#ffe600" strokeWidth={0.4} strokeDasharray="1 1" />
                <line x1={rotaPts[rotaPts.length - 1][0]} y1={rotaPts[rotaPts.length - 1][1]} x2={dx} y2={dy} stroke="#ffe600" strokeWidth={0.4} strokeDasharray="1 1" />
              </g>
            ) : (
              <g>
                <line x1={rx} y1={ry} x2={dx} y2={dy} stroke="#000" strokeWidth={1.3} />
                <line x1={rx} y1={ry} x2={dx} y2={dy} stroke="#ffe600" strokeWidth={0.7} strokeDasharray="2.2 1.2" />
              </g>
            )}
            {/* marco: losango azul */}
            <polygon points={`${rx},${ry - 2.2} ${rx + 1.8},${ry} ${rx},${ry + 2.2} ${rx - 1.8},${ry}`} fill="#1a4fd6" stroke="#fff" strokeWidth={0.3} />
            <text x={rx + (rotRefAncora === "start" ? 2.8 : -2.8)} y={ry + 0.7} fontSize={1.9} fontWeight="bold" textAnchor={rotRefAncora} fill="#fff" stroke="#000" strokeWidth={0.5} paintOrder="stroke">
              {nomeRef}
            </text>
          </g>
        )}
        {/* ponto do projeto */}
        <circle cx={dx} cy={dy} r={2.2} fill="none" stroke="#ffe600" strokeWidth={0.5} />
        <circle cx={dx} cy={dy} r={0.7} fill="#ffe600" stroke="#000" strokeWidth={0.15} />
        <text x={dx + 3} y={dy - 2.4} fontSize={1.9} fontWeight="bold" fill="#fff" stroke="#000" strokeWidth={0.5} paintOrder="stroke">{`OBRA ${rotDestino}`}</text>
        {/* norte */}
        <polygon points={`${ix + lado - 4},${iy + 2} ${ix + lado - 5.2},${iy + 5.4} ${ix + lado - 2.8},${iy + 5.4}`} fill="#fff" stroke="#000" strokeWidth={0.15} />
        <text x={ix + lado - 4} y={iy + 8.2} fontSize={2} textAnchor="middle" fill="#fff" fontWeight="bold">N</text>
        {/* barra de escala */}
        <rect x={ix + 1.5} y={iy + lado - 5.5} width={barra + 5} height={4.2} fill="#fff" fillOpacity={0.75} stroke="none" />
        <line x1={ix + 3} y1={iy + lado - 3} x2={ix + 3 + barra} y2={iy + lado - 3} stroke="#000" strokeWidth={0.5} />
        <text x={ix + 3 + barra / 2} y={iy + lado - 3.9} fontSize={1.6} textAnchor="middle" fill="#000">{fmtDist(passo)}</text>
      </g>
      <rect x={ix} y={iy} width={lado} height={lado} fill="none" stroke="#000" strokeWidth={0.3} />
      {ref && geo.distM !== undefined && geo.azimute !== undefined ? (
        <g>
          <text x={ix} y={iy + lado + 3.4} fontSize={1.9} fontWeight="bold" fill="#000">
            {geo.rota
              ? `${nomeRef} → obra: ${fmtDist(geo.rota.distM)} por via${geo.rota.duracaoS ? ` (~${Math.max(1, Math.round(geo.rota.duracaoS / 60))} min)` : ""}`
              : `${nomeRef} → obra: ${fmtDist(geo.distM)} em linha reta · az ${Math.round(geo.azimute)}° (${cardeal(geo.azimute)})`}
          </text>
        </g>
      ) : (
        <text x={ix} y={iy + lado + 3.4} fontSize={1.8} fill="#555">{`Raio ${raioM >= 1000 ? raioM / 1000 + " km" : raioM + " m"} · centrada na obra`}</text>
      )}
      <text x={ix} y={iy + lado + 6.6} fontSize={1.5} fill="#666">
        {`sem escala · ${fundo === "ruas" ? "mapa de ruas Esri" : fundo === "satelite" ? "imagem Esri World Imagery" : "imagem Esri + referências"}${geo.rota ? " · rota © OpenStreetMap" : ""}`}
      </text>

      {/* QR de localização da OBRA + dados do ponto */}
      <text x={qx} y={iy + 1.4} fontSize={1.5} fontWeight="bold" fill="#000">LOCALIZAÇÃO DA OBRA</text>
      <QrSvg texto={linkMapa(geo.destino)} x={qx} y={iy + 2.4} lado={22} />
      {[
        rotDestino,
        geo.destino.lat.toFixed(6),
        geo.destino.lng.toFixed(6),
        `UTM ${utm.zone}${utm.hemisphere === "S" ? "S" : "N"}`,
        `E ${Math.round(utm.easting)}`,
        `N ${Math.round(utm.northing)}`,
      ].map((t, i) => (
        <text key={i} x={qx} y={iy + 28.6 + i * 2.7} fontSize={1.8} fontWeight={i === 0 ? "bold" : undefined} fill="#000">
          {t}
        </text>
      ))}
    </g>
  );
}
