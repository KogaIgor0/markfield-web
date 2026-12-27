import { describe, expect, it } from "vitest";
import { TIPOS_PONTO_CONHECIDOS } from "./model";
import { SIMBOLOS, codigoPosteNorma, simboloDoTipo } from "./simbologia";

describe("simbologia DIS-NOR-012", () => {
  it("todo tipo de rede tem símbolo; genérico/outro não", () => {
    for (const t of TIPOS_PONTO_CONHECIDOS) {
      const s = simboloDoTipo(t);
      if (t === "generico" || t === "outro" || t === "padraoEntrada") expect(s).toBeUndefined();
      else expect(SIMBOLOS[s!].length).toBeGreaterThan(0);
    }
  });
  it("a instalar = existente + preenchimento (metade direita)", () => {
    expect(SIMBOLOS.POSTE_CIRC_INSTALAR.some((p) => p.k === "f")).toBe(true);
    expect(SIMBOLOS.POSTE_CIRC_EXIST.some((p) => p.k === "f")).toBe(false);
    for (const pr of SIMBOLOS.POSTE_MAD_INSTALAR) if (pr.k === "f") expect(pr.pts.every(([x]) => x >= -1e-9)).toBe(true);
  });
  it("código do poste no padrão da norma", () => {
    expect(codigoPosteNorma(11, 400, false)).toBe("11400");
    expect(codigoPosteNorma(11, 1000, false)).toBe("111000");
    expect(codigoPosteNorma(9, 300, true)).toBe("9300D");
  });
});
