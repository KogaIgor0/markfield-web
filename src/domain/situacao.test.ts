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

import { geometriaPlanta, lerCoordenada, azimuteEntre } from "./situacao";
describe("geometria com ponto de referência", () => {
  it("lerCoordenada aceita o formato do Google Maps", () => {
    expect(lerCoordenada("-22.433900, -46.812300")).toEqual({ lat: -22.4339, lng: -46.8123 });
    expect(lerCoordenada("-22,4339 -46,8123")).toEqual({ lat: -22.4339, lng: -46.8123 });
    expect(lerCoordenada("abc")).toBeNull();
    expect(lerCoordenada("-122, -46")).toBeNull();
  });
  it("enquadra marco + destino e mede distância/azimute", () => {
    const p = projetoVazio("x");
    p.pontos = [pt("c", "transformador", 0, 0.01)];
    p.meta.dadosPrancha = { situacao: { referencia: { lat: 0, lng: 0, nome: "Igreja" } } };
    const g = geometriaPlanta(p, p.pontos[0]);
    expect(g.distM).toBeCloseTo(1113, -1);
    expect(g.azimute).toBeCloseTo(90, 0);
    expect(g.raioM).toBeGreaterThan(g.distM! / 2);
    expect(g.centro.lng).toBeCloseTo(0.005, 4);
  });
  it("azimuteEntre norte", () => {
    expect(azimuteEntre({ lat: 0, lng: 0 }, { lat: 0.01, lng: 0 })).toBeCloseTo(0, 3);
  });
});
