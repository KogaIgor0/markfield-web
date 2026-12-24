import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import type { Projeto } from "../domain/model";
import { caminhoDoTrecho, mapaDePontos } from "../domain/trechos";

/**
 * Converte o modelo de domínio em FeatureCollections GeoJSON para o MapLibre.
 * As `properties` carregam só primitivos (o que o popup e o estilo precisam).
 */

export function pontosGeoJson(
  projeto: Projeto,
  papeis?: Map<string, string>,
  estaiIds?: Set<string>,
  estaiInstaladoIds?: Set<string>,
  sugCE4Ids?: Set<string>,
  estribosIds?: Set<string>,
  confirmadosIds?: Set<string>,
): FeatureCollection<Point> {
  const features: Feature<Point>[] = projeto.pontos.map((p) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [p.wgs84.lng, p.wgs84.lat] },
    properties: {
      id: p.id,
      numero: p.numero ?? "",
      tipo: p.tipo,
      papel: papeis?.get(p.id) ?? "",
      estai: estaiIds?.has(p.id) ?? false,
      estaiOk: estaiInstaladoIds?.has(p.id) ?? false,
      sugCE4: sugCE4Ids?.has(p.id) ?? false,
      estribo: estribosIds?.has(p.id) ?? false,
      estriboConf: confirmadosIds?.has(p.id) ?? false,
      observacao: p.observacao ?? "",
      precisaoM: p.precisaoM ?? null,
      criadoEm: p.criadoEm ?? "",
    },
  }));
  return { type: "FeatureCollection", features };
}

export function fotosGeoJson(projeto: Projeto): FeatureCollection<Point> {
  const features: Feature<Point>[] = projeto.fotos.map((f) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [f.wgs84.lng, f.wgs84.lat] },
    properties: {
      id: f.id,
      nome: f.nome ?? "",
      precisaoM: f.precisaoM ?? null,
      capturadaEm: f.capturadaEm ?? "",
      baixaConfianca: Boolean(f.baixaConfianca),
    },
  }));
  return { type: "FeatureCollection", features };
}

export function linhasGeoJson(projeto: Projeto): FeatureCollection<LineString> {
  const porId = mapaDePontos(projeto);
  const trechos: Feature<LineString>[] = projeto.trechos
    .map((t) => ({ t, cam: caminhoDoTrecho(t, porId) }))
    .filter((x): x is { t: typeof x.t; cam: NonNullable<typeof x.cam> } => Boolean(x.cam))
    .map(({ t, cam }) => ({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: cam.map((c) => [c.lng, c.lat]),
      },
      properties: {
        id: t.id,
        kind: "trecho",
        situacao: t.situacao ?? "",
        estilo: t.estilo ?? "rede",
        reduzida: Boolean(t.tracaoReduzida),
        observacao: t.observacao ?? "",
      },
    }));
  const livres: Feature<LineString>[] = projeto.linhasLivres.map((l) => ({
    type: "Feature",
    geometry: { type: "LineString", coordinates: l.caminho.map((c) => [c.lng, c.lat]) },
    properties: {
      id: l.id,
      kind: "livre",
      estilo: l.estilo ?? "continua",
      observacao: l.observacao ?? "",
    },
  }));
  return { type: "FeatureCollection", features: [...trechos, ...livres] };
}
