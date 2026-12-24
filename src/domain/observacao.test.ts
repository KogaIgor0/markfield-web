import { describe, it, expect } from "vitest";
import { quebrarObservacao } from "./observacao";

describe("quebrarObservacao", () => {
  it("texto curto fica numa linha", () => {
    expect(quebrarObservacao("11200 N1")).toEqual(["11200 N1"]);
  });
  it("vazio/indefinido → sem linhas", () => {
    expect(quebrarObservacao(undefined)).toEqual([]);
    expect(quebrarObservacao("  \n ")).toEqual([]);
  });
  it("quebra por palavra e respeita \\n", () => {
    expect(quebrarObservacao("poste com trincas na base\nverificar", 12)).toEqual([
      "poste com",
      "trincas na",
      "base",
      "verificar",
    ]);
  });
  it("corta palavra gigante e limita linhas com reticências", () => {
    expect(quebrarObservacao("abcdefghijkl", 5)).toEqual(["abcde", "fghij", "kl"]);
    const r = quebrarObservacao("a b c d e f g h", 1, 3);
    expect(r).toHaveLength(3);
    expect(r[2].endsWith("…")).toBe(true);
  });
});
