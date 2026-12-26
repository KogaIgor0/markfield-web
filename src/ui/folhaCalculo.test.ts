import { describe, expect, it } from "vitest";
import { projetoVazio, type Ponto, type Trecho } from "../domain/model";
import { modelarEsforcos } from "../domain/esforco";
import { layoutFolha } from "../domain/prancha";
import { itensCalculo, paginarCalculo } from "./FolhaCalculo";

function cadeia(n: number) {
  const p = projetoVazio("x");
  p.pontos = Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, tipo: "postePropostoo", numero: String(i + 1),
    wgs84: { lat: -22 + (i % 2) * 0.0002, lng: -47 + i * 0.0004 },
  })) as unknown as Ponto[];
  p.trechos = Array.from({ length: n - 1 }, (_, i) => ({
    id: `t${i}`, classe: "primaria", dePontoId: `p${i}`, aPontoId: `p${i + 1}`,
  })) as unknown as Trecho[];
  return p;
}

describe("memória de cálculo", () => {
  it("lista cada poste novo com suas lanças e componentes", () => {
    const p = cadeia(4);
    const e = modelarEsforcos(p);
    const it = itensCalculo(p, e);
    expect(it).toHaveLength(4);
    expect(it[0].e.lancas).toHaveLength(1);
    expect(it[1].e.lancas).toHaveLength(2);
    const { rx = 0, ry = 0, esforcoDaN } = it[0].e;
    expect(Math.hypot(rx, ry)).toBeCloseTo(esforcoDaN, 6);
  });
  it("pagina quando a tabela não cabe", () => {
    const p = cadeia(60);
    const e = modelarEsforcos(p);
    const lay = layoutFolha("A3", "paisagem");
    const pgs = paginarCalculo(p, e, lay.desenho);
    expect(pgs.length).toBeGreaterThan(1);
    const total = pgs.reduce((s, g) => s + g.linhas.length, 0);
    expect(total).toBe(60);
    for (const g of pgs) for (const l of g.linhas) expect(l.y + l.h).toBeLessThanOrEqual(lay.desenho.y + lay.desenho.h + 1e-6);
  });
});
