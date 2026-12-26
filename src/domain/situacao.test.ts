import { describe, expect, it } from "vitest";
import { linkMapa, pontoReferencia, projecaoLocal, raioPlantaM, situacaoAtiva } from "./situacao";
import { projetoVazio, type Ponto } from "./model";

const pt = (id: string, tipo: Ponto["tipo"], lat: number, lng: number): Ponto =>
  ({ id, tipo, wgs84: { lat, lng }, numero: id } as unknown as Ponto);

describe("situacao", () => {
  it("link do mapa com 6 casas", () => {
    expect(linkMapa({ lat: -22.4339, lng: -46.8123 })).toBe("https://www.google.com/maps?q=-22.433900,-46.812300");
  });
  it("referência: usuário > trafo novo > ponto novo", () => {
    const p = projetoVazio("x");
    p.pontos = [pt("a", "posteCircularExistente", 0, 0), pt("b", "postePropostoo", 0, 0.001), pt("c", "transformador", 0, 0.002)];
    expect(pontoReferencia(p)?.id).toBe("c");
    p.meta.dadosPrancha = { situacao: { pontoId: "b" } };
    expect(pontoReferencia(p)?.id).toBe("b");
  });
  it("projeção local em metros", () => {
    const f = projecaoLocal({ lat: 0, lng: 0 });
    const q = f({ lat: 0.001, lng: 0.001 });
    expect(q.y).toBeCloseTo(110.6, 0);
    expect(q.x).toBeCloseTo(111.3, 0);
  });
  it("raio automático cobre a rede nova com folga", () => {
    const p = projetoVazio("x");
    p.pontos = [pt("c", "transformador", 0, 0), pt("d", "postePropostoo", 0.0027, 0)]; // ~300 m
    expect(raioPlantaM(p, { lat: 0, lng: 0 })).toBe(400);
    p.meta.dadosPrancha = { situacao: { raioM: 1000 } };
    expect(raioPlantaM(p, { lat: 0, lng: 0 })).toBe(1000);
  });
  it("ocultar desliga", () => {
    const p = projetoVazio("x");
    p.pontos = [pt("a", "postePropostoo", 0, 0)];
    expect(situacaoAtiva(p)).toBe(true);
    p.meta.dadosPrancha = { situacao: { ocultar: true } };
    expect(situacaoAtiva(p)).toBe(false);
  });
});
