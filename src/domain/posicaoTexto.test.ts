import { describe, it, expect } from "vitest";
import { projetoVazio } from "./model";
import { posicaoTextoPonto } from "./posicaoTexto";

describe("posicaoTextoPonto", () => {
  it("rede horizontal à esquerda e à direita: o texto sai por cima ou por baixo, nunca sobre a linha", () => {
    const pr = projetoVazio("p");
    pr.pontos.push(
      { id: "a", tipo: "posteMadeira", wgs84: { lat: 0, lng: 0 }, origem: "campo" },
      { id: "b", tipo: "posteMadeira", wgs84: { lat: 0, lng: 0.001 }, origem: "campo" },
      { id: "c", tipo: "posteMadeira", wgs84: { lat: 0, lng: -0.001 }, origem: "campo" },
    );
    pr.trechos.push(
      { id: "1", classe: "indefinida", dePontoId: "a", aPontoId: "b", origem: "campo" },
      { id: "2", classe: "indefinida", dePontoId: "a", aPontoId: "c", origem: "campo" },
    );
    const pos = posicaoTextoPonto(pr, pr.pontos[0]);
    expect([0, 1, 2, 3]).toContain(pos);
    expect(pos).toBe(0); // todos os cantos empatam (45° das duas direções) → prefere cima-direita
  });
  it("respeita a posição escolhida pelo usuário", () => {
    const pr = projetoVazio("p");
    pr.pontos.push({ id: "a", tipo: "posteMadeira", wgs84: { lat: 0, lng: 0 }, origem: "campo", balaoPos: 3 });
    expect(posicaoTextoPonto(pr, pr.pontos[0])).toBe(3);
  });
  it("linha saindo para a direita: texto vai para a esquerda", () => {
    const pr = projetoVazio("p");
    pr.pontos.push(
      { id: "a", tipo: "posteMadeira", wgs84: { lat: 0, lng: 0 }, origem: "campo" },
      { id: "b", tipo: "posteMadeira", wgs84: { lat: 0, lng: 0.001 }, origem: "campo" },
    );
    pr.trechos.push({ id: "1", classe: "indefinida", dePontoId: "a", aPontoId: "b", origem: "campo" });
    expect([1, 3]).toContain(posicaoTextoPonto(pr, pr.pontos[0]));
  });
});
