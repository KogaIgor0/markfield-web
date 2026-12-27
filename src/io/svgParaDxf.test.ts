import { describe, expect, it } from "vitest";
import {
  cortarPoligono, cortarPolilinha, lerPath, lerTransform, aplica, textoDxf, triangular, corParaAci, lerCor,
} from "./svgParaDxf";

describe("svgParaDxf — helpers", () => {
  it("transform: translate + rotate em torno de ponto", () => {
    const m = lerTransform("translate(10, 5) rotate(90, 2, 2)");
    const [x, y] = aplica(m, 4, 2); // (4,2) gira 90° em torno de (2,2) → (2,4); depois +10,+5
    expect(x).toBeCloseTo(12);
    expect(y).toBeCloseTo(9);
  });
  it("path: M L Z e arco A vira vários pontos", () => {
    const [sp] = lerPath("M 0 -2 A 2 2 0 0 1 0 2 Z");
    expect(sp.fechado).toBe(true);
    expect(sp.pts.length).toBeGreaterThan(6);
    // meia-volta com sweep=1 passa pelo lado direito (x>0)
    expect(Math.max(...sp.pts.map((p) => p[0]))).toBeCloseTo(2, 1);
  });
  it("corte de polilinha pelo retângulo", () => {
    const r = { x0: 0, y0: 0, x1: 10, y1: 10 };
    const out = cortarPolilinha([[-5, 5], [15, 5]], r);
    expect(out).toHaveLength(1);
    expect(out[0][0][0]).toBeCloseTo(0);
    expect(out[0][1][0]).toBeCloseTo(10);
    expect(cortarPolilinha([[-5, -5], [-1, -1]], r)).toHaveLength(0);
  });
  it("corte de polígono e triangulação de polígono côncavo", () => {
    const r = { x0: 0, y0: 0, x1: 10, y1: 10 };
    const q = cortarPoligono([[-5, -5], [5, -5], [5, 5], [-5, 5]], r);
    expect(q.length).toBeGreaterThanOrEqual(3);
    // perfil "L" (côncavo): área 3 = 3 triângulos de área 1 (2 quadrados)… total 3
    const L = triangular([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]);
    const area = L.reduce((s, [a, b, c]) => s + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, 0);
    expect(area).toBeCloseTo(3);
  });
  it("texto: sem acento e grau vira %%d", () => {
    expect(textoDxf("Poste ção 90° · Ø")).toBe("Poste cao 90%%d - ?");
  });
  it("cores: vermelho→1, preto→7, cinza→8", () => {
    expect(corParaAci(lerCor("rgb(204, 0, 0)")!)).toBe(1);
    expect(corParaAci(lerCor("#000")!)).toBe(7);
    expect(corParaAci(lerCor("rgb(136, 136, 136)")!)).toBe(8);
    expect(lerCor("none")).toBeNull();
  });
});

import { fatorLarguraTexto, larguraArialEm } from "./svgParaDxf";
describe("svgParaDxf — largura do texto em Arial", () => {
  it("mede em em: 'AAA' > 'iii'", () => {
    expect(larguraArialEm("AAA")).toBeGreaterThan(larguraArialEm("iii"));
    expect(larguraArialEm("0")).toBeCloseTo(0.556, 3);
  });
  it("só encolhe: nunca passa de 1 e respeita o piso de 0,5", () => {
    expect(fatorLarguraTexto("ATERRAMENTO", 2, 1000)).toBe(1);
    expect(fatorLarguraTexto("ATERRAMENTO", 2, 1)).toBe(0.5);
    const f = fatorLarguraTexto("ATERRAMENTO - 3CHFU15K", 2, 20);
    expect(f).toBeGreaterThan(0.5);
    expect(f).toBeLessThan(1);
  });
  it("sem medida de largura, não altera", () => {
    expect(fatorLarguraTexto("X", 2, null)).toBe(1);
  });
});
