import { describe, expect, it } from "vitest";
import type { Ponto, Projeto, Trecho } from "./model";
import { modelarEsforcos } from "./esforco";
import { resumoMateriais } from "./materiais";

const lat0 = -20.71, lng0 = -50.06;
const P = (id: string, xm: number, tipo: Ponto["tipo"], extra: Partial<Ponto> = {}): Ponto => ({
  id, tipo, numero: id,
  wgs84: { lat: lat0, lng: lng0 + xm / 104000 },
  origem: "web", ...extra,
});
const tr = (id: string, de: string, a: string): Trecho => ({ id, classe: "indefinida", estilo: "rede", dePontoId: de, aPontoId: a, origem: "web" });
const proj = (pontos: Ponto[], trechos: Trecho[]): Projeto => ({
  schemaVersion: 1,
  meta: { nome: "t", criadoEm: "2026-01-01T00:00:00Z", atualizadoEm: "2026-01-01T00:00:00Z" },
  pontos, trechos, linhasLivres: [], fotos: [], referencias: [],
});

describe("estai de poste EXISTENTE", () => {
  const estais = [{ id: "e1", azimuteGraus: 90, auto: false }];
  const pr = proj(
    [P("A", 0, "posteCircularExistente"), P("B", 100, "posteCircularExistente", { estais })],
    [tr("t", "A", "B")],
  );

  it("é resolvido para o desenho, mas não vira pendência", () => {
    const r = modelarEsforcos(pr);
    const b = r.postes.get("B")!;
    expect(b.estais.length).toBe(1);
    expect(b.precisaEstai).toBe(false);
    expect(b.pendente).toBe(false);
    expect(r.pendentes).toBe(0);
  });

  it("não entra no quantitativo de materiais", () => {
    const r = modelarEsforcos(pr);
    expect(resumoMateriais(pr, new Map(), r, 0).estais).toBe(0);
  });
});
