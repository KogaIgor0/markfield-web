import { describe, expect, it } from "vitest";
import { projetoVazio } from "./model";
import { criarProjetoDeLevantamento, definirPacote, ehLevantamento, semPacote } from "./pacote";

const pacote = { concessionaria: "neoenergia-elektro", tipoProjeto: "posto-transformacao" } as const;
const lev = () => {
  const p = projetoVazio("Valdir", "compacta");
  p.meta.tipo = "levantamento";
  p.meta.projetoId = "abc";
  p.pontos.push({ id: "a", tipo: "postePropostoo", wgs84: { lat: 0, lng: 0 }, origem: "app" } as never);
  return p;
};

describe("pacote do projeto", () => {
  it("levantamento do app é reconhecido; projeto novo e antigo não", () => {
    expect(ehLevantamento(lev())).toBe(true);
    expect(semPacote(lev())).toBe(false);
    const antigo = projetoVazio("x", "compacta");
    expect(ehLevantamento(antigo)).toBe(false);
    expect(semPacote(antigo)).toBe(true);
  });
  it("criar projeto é uma cópia: levantamento intacto, projeto sem projetoId e com origem", () => {
    const l = lev();
    const antes = JSON.stringify(l);
    const pr = criarProjetoDeLevantamento(l, { nome: "Obra X", pacote });
    expect(JSON.stringify(l)).toBe(antes);
    expect(ehLevantamento(pr)).toBe(false);
    expect(pr.meta.pacote).toEqual(pacote);
    expect(pr.meta.projetoId).toBeUndefined();
    expect(pr.meta.levantamentoOrigem).toEqual({ projetoId: "abc", nome: "Valdir" });
    expect(pr.meta.nome).toBe("Obra X");
    expect(pr.pontos).toHaveLength(1);
    pr.pontos[0].numero = "9"; // editar o projeto não toca no levantamento
    expect(l.pontos[0].numero).toBeUndefined();
  });
  it("definirPacote classifica no próprio arquivo", () => {
    const p = definirPacote(projetoVazio("x", "compacta"), pacote);
    expect(semPacote(p)).toBe(false);
    expect(p.meta.pacote?.tipoProjeto).toBe("posto-transformacao");
  });
});
