import { describe, expect, it } from "vitest";
import { quadkey, vetorizarAlturas } from "./dossel";

describe("dossel", () => {
  it("quadkey do zoom 10 tem 10 dígitos e bate com um caso conhecido", () => {
    expect(quadkey(3, 5, 3)).toBe("213"); // x=011, y=101 → 1+2*... = 2,1,3
    expect(quadkey(5923 >> 4, 9124 >> 4, 10)).toHaveLength(10);
  });
  it("vetoriza um bloco de copa e ignora ruído de 1 pixel", () => {
    const w = 20, h = 20;
    const v = new Uint8Array(w * h);
    for (let y = 3; y < 9; y++) for (let x = 4; x < 10; x++) v[y * w + x] = 10; // bloco 6x6
    v[15 * w + 15] = 12; // 1 px isolado
    const r = vetorizarAlturas(v, w, h, 3);
    expect(r).toHaveLength(1);
    const xs = r[0][0].map((p) => p[0]), ys = r[0][0].map((p) => p[1]);
    // calibra a posição: o bloco ocupa colunas 4..9 e linhas 3..8 → bordas entre 3.5 e 10.5 / 2.5 e 9.5 (centros de pixel)
    console.log("bbox", Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys));
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(5);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(7.5);
  });
  it("mantém furo (clareira) dentro do capão", () => {
    const w = 30, h = 30;
    const v = new Uint8Array(w * h);
    for (let y = 5; y < 25; y++) for (let x = 5; x < 25; x++) v[y * w + x] = 8;
    for (let y = 12; y < 18; y++) for (let x = 12; x < 18; x++) v[y * w + x] = 0;
    const r = vetorizarAlturas(v, w, h, 3);
    expect(r).toHaveLength(1);
    expect(r[0].length).toBe(2);
  });
});
