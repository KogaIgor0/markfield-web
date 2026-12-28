import { describe, expect, it } from "vitest";
import { projetoVazio } from "./model";
import { marcasAoLongo, adicionarLinhaLivre, comprimentoLinhaM, editarLinhaLivre, limparCaminho, removerLinhaLivre, infoEstiloLinha } from "./linhas";

const A = { lat: -20.0, lng: -49.0 };
const B = { lat: -20.0, lng: -48.999 }; // ~104 m a leste
const C = { lat: -19.999, lng: -48.999 };

describe("linhas livres", () => {
  it("cria linha com 2+ vértices e id estável com prefixo ln_", () => {
    const r = adicionarLinhaLivre(projetoVazio("t"), [A, B], "cerca");
    expect(r).not.toBeNull();
    expect(r!.id.startsWith("ln_")).toBe(true);
    expect(r!.projeto.linhasLivres).toHaveLength(1);
    expect(r!.projeto.linhasLivres[0].origem).toBe("web");
  });
  it("rejeita traçado com menos de 2 vértices distintos (clique duplo no mesmo ponto)", () => {
    expect(adicionarLinhaLivre(projetoVazio("t"), [A, A], "cerca")).toBeNull();
    expect(limparCaminho([A, A, B])).toHaveLength(2);
  });
  it("comprimento soma os segmentos", () => {
    expect(comprimentoLinhaM([A, B, C])).toBeGreaterThan(200);
    expect(comprimentoLinhaM([A])).toBe(0);
  });
  it("edita e remove sem mexer nas outras linhas", () => {
    let p = adicionarLinhaLivre(projetoVazio("t"), [A, B], "cerca")!.projeto;
    const r2 = adicionarLinhaLivre(p, [B, C], "pontoTraco")!;
    p = r2.projeto;
    const id1 = p.linhasLivres[0].id;
    p = editarLinhaLivre(p, id1, { estilo: "outro", observacao: "divisa" });
    expect(p.linhasLivres[0].estilo).toBe("outro");
    expect(p.linhasLivres[1].estilo).toBe("pontoTraco");
    p = removerLinhaLivre(p, id1);
    expect(p.linhasLivres.map((l) => l.id)).toEqual([r2.id]);
  });
  it("estilo desconhecido cai no padrão (caminho)", () => {
    expect(infoEstiloLinha(undefined).id).toBe("continua");
    expect(infoEstiloLinha("cerca").camadaDxf).toBe("MF_CERCA");
  });
  it("marcas da cerca: uma a cada passo, perpendiculares, contínuas entre segmentos", () => {
    const d = marcasAoLongo([[0, 0], [30, 0]], 6, 1);
    const n = (d.match(/M/g) ?? []).length;
    expect(n).toBe(5); // 3, 9, 15, 21, 27
    expect(d.startsWith("M3.00 1.00 L3.00 -1.00")).toBe(true);
    // dois segmentos de 15: o passo continua na dobra (mesmas 5 marcas)
    expect((marcasAoLongo([[0, 0], [15, 0], [15, 15]], 6, 1).match(/M/g) ?? []).length).toBe(5);
    expect(marcasAoLongo([[0, 0]])).toBe("");
  });
});

import { rotuloCerca, marcasXAoLongo, posicaoTextoLinha } from "./linhas";
describe("cerca: texto e marcas ×", () => {
  it("monta o rótulo DIVISA 5FF", () => {
    expect(rotuloCerca({ finalidade: "divisa", arame: "farpado", fios: 5 })).toBe("DIVISA 5FF");
    expect(rotuloCerca({ finalidade: "CERCA", arame: "liso", fios: 4 })).toBe("CERCA 4FL");
    expect(rotuloCerca({ finalidade: "CERCA", arame: "tela" })).toBe("CERCA TELA");
    expect(rotuloCerca({ texto: "divisa 6ff", finalidade: "X" })).toBe("DIVISA 6FF");
    expect(rotuloCerca(undefined)).toBe("");
  });
  it("gera 2 diagonais por marca e texto legível (nunca de cabeça para baixo)", () => {
    const d = marcasXAoLongo([[0, 0], [35, 0]], 3.5);
    expect((d.match(/M/g) ?? []).length).toBe(20); // 10 marcas × 2
    const t = posicaoTextoLinha([[0, 0], [-30, -5]])!;
    expect(Math.abs(t.ang)).toBeLessThanOrEqual(90);
  });
});

import { adicionarMarcaCerca, removerMarcaCerca, projetarNaLinha } from "./linhas";
describe("marcas da cerca", () => {
  it("encaixa o clique na linha e permite remover", () => {
    const base = adicionarLinhaLivre(projetoVazio("t"), [{ lat: -20, lng: -49 }, { lat: -20, lng: -48.999 }], "cerca")!;
    // clique ~10 m ao norte do meio da linha
    const clique = { lat: -20 + 10 / 111320, lng: -48.9995 };
    const pr = projetarNaLinha(base.projeto.linhasLivres[0].caminho, clique)!;
    expect(pr.distM).toBeGreaterThan(9);
    expect(pr.pos.lat).toBeCloseTo(-20, 6); // caiu SOBRE a linha
    const p1 = adicionarMarcaCerca(base.projeto, base.id, "seccionamento", clique);
    const m = p1.linhasLivres[0].marcas!;
    expect(m).toHaveLength(1);
    expect(m[0].tipo).toBe("seccionamento");
    const p2 = removerMarcaCerca(p1, base.id, m[0].id);
    expect(p2.linhasLivres[0].marcas).toBeUndefined();
  });
});

import { editarMarcaCerca } from "./linhas";
describe("mover marcas da cerca", () => {
  it("grava posição do símbolo e nova posição na linha", () => {
    const base = adicionarLinhaLivre(projetoVazio("t"), [{ lat: -20, lng: -49 }, { lat: -20, lng: -48.999 }], "cerca")!;
    const p1 = adicionarMarcaCerca(base.projeto, base.id, "aterramento", { lat: -20, lng: -48.9995 });
    const id = p1.linhasLivres[0].marcas![0].id;
    const p2 = editarMarcaCerca(p1, base.id, id, { sim: { dx: -3, dy: 4 } });
    expect(p2.linhasLivres[0].marcas![0].sim).toEqual({ dx: -3, dy: 4 });
    const p3 = editarMarcaCerca(p2, base.id, id, { pos: { lat: -20, lng: -48.9992 }, sim: undefined });
    expect(p3.linhasLivres[0].marcas![0].pos.lng).toBeCloseTo(-48.9992, 6);
    expect(p3.linhasLivres[0].marcas![0].sim).toBeUndefined();
  });
});

import { editarCaminhoLinha, acharLinha } from "./linhas";
describe("editar vértices da linha", () => {
  it("troca o caminho e as marcas da cerca acompanham o traçado novo", () => {
    let p = projetoVazio("t");
    const r = adicionarLinhaLivre(p, [A, B], "cerca")!;
    p = adicionarMarcaCerca(r.projeto, r.id, "aterramento", { lat: -20.0, lng: -48.9995 });
    // vértice B sobe ~111 m (para C): a marca, que estava no meio do trecho A–B, vai para o trecho novo A–C
    const novo = editarCaminhoLinha(p, r.id, [A, C]);
    const l = acharLinha(novo, r.id)!;
    expect(l.caminho).toEqual([A, C]);
    const m = l.marcas![0];
    const pr = projetarNaLinha(l.caminho, m.pos)!;
    expect(pr.distM).toBeLessThan(0.5); // continua SOBRE a linha
    expect(m.id).toBe(p.linhasLivres[0].marcas![0].id);
  });
  it("recusa caminho com menos de 2 vértices", () => {
    const r = adicionarLinhaLivre(projetoVazio("t"), [A, B], "cerca")!;
    expect(editarCaminhoLinha(r.projeto, r.id, [A])).toBe(r.projeto);
  });
  it("inclui e exclui vértices", () => {
    const r = adicionarLinhaLivre(projetoVazio("t"), [A, B], "cerca")!;
    const com3 = editarCaminhoLinha(r.projeto, r.id, [A, C, B]);
    expect(acharLinha(com3, r.id)!.caminho).toHaveLength(3);
    expect(acharLinha(editarCaminhoLinha(com3, r.id, [A, B]), r.id)!.caminho).toHaveLength(2);
  });
});
