import { describe, expect, it } from "vitest";
import { projetoVazio, type Projeto } from "./model";
import { angulosDaRede } from "./angulos";

const D = 0.001; // ~111 m
function mk(pontos: [string, string, number, number][], trechos: [string, string, "proposta" | "existente"][]): Projeto {
  const p = projetoVazio("t", "compacta");
  return {
    ...p,
    pontos: pontos.map(([id, tipo, lat, lng]) => ({ id, tipo, wgs84: { lat, lng }, origem: "web" })) as never,
    trechos: trechos.map(([a, b, s], i) => ({ id: `t${i}`, dePontoId: a, aPontoId: b, classe: "primaria", situacao: s, origem: "web" })) as never,
  };
}

describe("angulosDaRede", () => {
  it("poste novo em curva de 90°: deflexão 90", () => {
    const pr = mk(
      [["a", "postePropostoo", 0, 0], ["b", "postePropostoo", 0, D], ["c", "postePropostoo", D, D]],
      [["a", "b", "proposta"], ["b", "c", "proposta"]],
    );
    const r = angulosDaRede(pr);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ pontoId: "b", tipo: "deflexao" });
    expect(r[0].graus).toBeCloseTo(90, 0);
  });
  it("tangente (reto) não mostra ângulo", () => {
    const pr = mk(
      [["a", "postePropostoo", 0, 0], ["b", "postePropostoo", 0, D], ["c", "postePropostoo", 0, 2 * D]],
      [["a", "b", "proposta"], ["b", "c", "proposta"]],
    );
    expect(angulosDaRede(pr)).toHaveLength(0);
  });
  it("derivação perpendicular da rede existente = 90°", () => {
    const pr = mk(
      [["e1", "posteCircularExistente", 0, 0], ["e2", "posteCircularExistente", 0, D], ["e3", "posteCircularExistente", 0, 2 * D], ["n1", "postePropostoo", D, D]],
      [["e1", "e2", "existente"], ["e2", "e3", "existente"], ["e2", "n1", "proposta"]],
    );
    const r = angulosDaRede(pr);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ pontoId: "e2", tipo: "derivacao", b: "n1" });
    expect(r[0].graus).toBeCloseTo(90, 0);
  });
  it("derivação inclinada: ângulo menor entre ramal e rede existente", () => {
    // ramal sai a 45° para o lado do e3
    const pr = mk(
      [["e1", "posteCircularExistente", 0, 0], ["e2", "posteCircularExistente", 0, D], ["e3", "posteCircularExistente", 0, 2 * D], ["n1", "postePropostoo", D, 2 * D]],
      [["e1", "e2", "existente"], ["e2", "e3", "existente"], ["e2", "n1", "proposta"]],
    );
    const r = angulosDaRede(pr);
    expect(r[0].graus).toBeCloseTo(45, 0);
    expect(r[0].a).toBe("e3");
  });
  it("saída da ponta da rede existente com desvio vira deflexão", () => {
    const pr = mk(
      [["e1", "posteCircularExistente", 0, 0], ["e2", "posteCircularExistente", 0, D], ["n1", "postePropostoo", D, D]],
      [["e1", "e2", "existente"], ["e2", "n1", "proposta"]],
    );
    const r = angulosDaRede(pr);
    expect(r).toHaveLength(1);
    expect(r[0].tipo).toBe("deflexao");
    expect(r[0].graus).toBeCloseTo(90, 0);
  });
});
