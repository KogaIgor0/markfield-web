import { describe, it, expect } from "vitest";
import { projetoVazio, type Ponto } from "./model";
import {
  acharPonto,
  adicionarPonto,
  adicionarTrecho,
  editarPonto,
  moverPonto,
  proximoNumero,
  removerPonto,
  removerTrecho,
} from "./edicao";
import { deUtm, paraUtm } from "../geo/utm";

function comDoisPostes() {
  const projeto = projetoVazio("Rede");
  const a: Ponto = { id: "pt_a", tipo: "postePropostoo", numero: "1", wgs84: { lat: -20.71, lng: -50.06 }, origem: "campo" };
  const b: Ponto = { id: "pt_b", tipo: "postePropostoo", numero: "2", wgs84: { lat: -20.72, lng: -50.07 }, origem: "campo" };
  projeto.pontos.push(a, b);
  return { projeto, a, b };
}

function comPonto(): { projeto: ReturnType<typeof projetoVazio>; id: string } {
  const projeto = projetoVazio("Teste");
  const p: Ponto = {
    id: "pt_1",
    tipo: "postePropostoo",
    numero: "1",
    wgs84: { lat: -20.7142737, lng: -50.0617086 },
    origem: "campo",
  };
  projeto.pontos.push(p);
  return { projeto, id: p.id };
}

describe("motor de edição", () => {
  it("move um ponto sem mutar o projeto original", () => {
    const { projeto, id } = comPonto();
    const antesLat = projeto.pontos[0].wgs84.lat;
    const novo = moverPonto(projeto, id, { lat: -20.71, lng: -50.06 });
    expect(novo.pontos[0].wgs84).toEqual({ lat: -20.71, lng: -50.06 });
    expect(projeto.pontos[0].wgs84.lat).toBe(antesLat); // original intacto
    expect(novo).not.toBe(projeto);
    expect(novo.meta.atualizadoEm >= projeto.meta.atualizadoEm).toBe(true);
  });

  it("edita atributos preservando o resto", () => {
    const { projeto, id } = comPonto();
    const novo = editarPonto(projeto, id, { tipo: "transformador", observacao: "12600 trafo" });
    expect(novo.pontos[0].tipo).toBe("transformador");
    expect(novo.pontos[0].observacao).toBe("12600 trafo");
    expect(novo.pontos[0].numero).toBe("1"); // inalterado
    expect(novo.pontos[0].wgs84).toEqual(projeto.pontos[0].wgs84);
  });

  it("remove um ponto", () => {
    const { projeto, id } = comPonto();
    const novo = removerPonto(projeto, id);
    expect(novo.pontos).toHaveLength(0);
    expect(projeto.pontos).toHaveLength(1); // original intacto
  });

  it("adiciona ponto com origem web, id novo e número sugerido", () => {
    const { projeto } = comPonto();
    const { projeto: novo, id } = adicionarPonto(projeto, "generico", { lat: -20.7, lng: -50.06 });
    expect(novo.pontos).toHaveLength(2);
    const criado = acharPonto(novo, id)!;
    expect(criado.origem).toBe("web");
    expect(criado.tipo).toBe("generico");
    expect(criado.numero).toBe("2"); // maior (1) + 1
  });

  it("proximoNumero ignora números não numéricos", () => {
    const projeto = projetoVazio("X");
    projeto.pontos.push({ id: "a", tipo: "generico", numero: "abc", wgs84: { lat: 0, lng: 0 }, origem: "web" });
    projeto.pontos.push({ id: "b", tipo: "generico", numero: "7", wgs84: { lat: 0, lng: 0 }, origem: "web" });
    expect(proximoNumero(projeto)).toBe("8");
  });
});

describe("trechos ligando postes", () => {
  it("liga dois postes pegando as coordenadas exatas (snap)", () => {
    const { projeto, a, b } = comDoisPostes();
    const { projeto: novo, id } = adicionarTrecho(projeto, a.id, b.id);
    expect(id).not.toBe("");
    expect(novo.trechos).toHaveLength(1);
    const t = novo.trechos[0];
    expect(t.dePontoId).toBe(a.id);
    expect(t.aPontoId).toBe(b.id);
    expect(t.estilo).toBe("rede");
    expect(t.caminho).toEqual([a.wgs84, b.wgs84]);
  });

  it("não liga um poste a ele mesmo", () => {
    const { projeto, a } = comDoisPostes();
    const { id } = adicionarTrecho(projeto, a.id, a.id);
    expect(id).toBe("");
  });

  it("mover um poste leva junto a ponta do trecho ligado", () => {
    const { projeto, a, b } = comDoisPostes();
    const ligado = adicionarTrecho(projeto, a.id, b.id).projeto;
    const movido = moverPonto(ligado, a.id, { lat: -20.99, lng: -50.99 });
    expect(movido.trechos[0].caminho![0]).toEqual({ lat: -20.99, lng: -50.99 });
    expect(movido.trechos[0].caminho![1]).toEqual(b.wgs84); // outra ponta intacta
  });

  it("excluir um poste remove os trechos ligados a ele", () => {
    const { projeto, a, b } = comDoisPostes();
    const ligado = adicionarTrecho(projeto, a.id, b.id).projeto;
    const semA = removerPonto(ligado, a.id);
    expect(semA.trechos).toHaveLength(0);
  });

  it("removerTrecho tira só o trecho", () => {
    const { projeto, a, b } = comDoisPostes();
    const { projeto: ligado, id } = adicionarTrecho(projeto, a.id, b.id);
    const semTrecho = removerTrecho(ligado, id);
    expect(semTrecho.trechos).toHaveLength(0);
    expect(semTrecho.pontos).toHaveLength(2); // postes ficam
  });
});

describe("UTM ida-e-volta", () => {
  it("WGS84 → UTM → WGS84 fecha o ciclo", () => {
    const original = { lat: -20.7142737, lng: -50.0617086 };
    const volta = deUtm(paraUtm(original));
    expect(volta.lat).toBeCloseTo(original.lat, 9);
    expect(volta.lng).toBeCloseTo(original.lng, 9);
  });
});

describe("numeração só do que é projetado", () => {
  it("proximoNumero ignora postes existentes", async () => {
    const { proximoNumero } = await import("./edicao");
    const { projetoVazio } = await import("./model");
    const pr = projetoVazio("n");
    pr.pontos.push(
      { id: "a", tipo: "posteCircularExistente", numero: "9", wgs84: { lat: 0, lng: 0 }, origem: "campo" },
      { id: "b", tipo: "postePropostoo", numero: "2", wgs84: { lat: 0, lng: 0 }, origem: "campo" },
    );
    expect(proximoNumero(pr)).toBe("3");
  });
});

describe("ligar postes existentes", () => {
  it("trecho entre dois existentes nasce como rede existente, sem cabo herdado", async () => {
    const { adicionarTrecho } = await import("./edicao");
    const { projetoVazio } = await import("./model");
    const pr = projetoVazio("x");
    pr.pontos.push(
      { id: "a", tipo: "posteMadeira", wgs84: { lat: 0, lng: 0 }, origem: "campo" },
      { id: "b", tipo: "posteDuploTExistente", wgs84: { lat: 0, lng: 0.001 }, origem: "campo" },
      { id: "c", tipo: "postePropostoo", wgs84: { lat: 0, lng: 0.002 }, origem: "web" },
    );
    const r1 = adicionarTrecho(pr, "a", "b");
    expect(r1.projeto.trechos[0].situacao).toBe("existente");
    const r2 = adicionarTrecho(r1.projeto, "b", "c");
    expect(r2.projeto.trechos[1].situacao).toBe("proposta");
  });
});

describe("rede existente fora dos cálculos de projeto", () => {
  it("materiais ignoram postes e trechos existentes; vãos longos existentes não são divididos", async () => {
    const { resumoMateriais } = await import("./materiais");
    const { vaosLongos, dividirVaos } = await import("./vaos");
    const { projetoVazio } = await import("./model");
    const pr = projetoVazio("m");
    pr.pontos.push(
      { id: "e1", tipo: "posteMadeira", wgs84: { lat: 0, lng: 0 }, origem: "campo" },
      { id: "e2", tipo: "posteMadeira", wgs84: { lat: 0, lng: 0.004 }, origem: "campo" }, // ~440 m
      { id: "p1", tipo: "postePropostoo", wgs84: { lat: 0, lng: 0.0041 }, origem: "web" },
    );
    pr.trechos.push(
      { id: "t1", classe: "indefinida", dePontoId: "e1", aPontoId: "e2", origem: "campo", situacao: "existente" },
      { id: "t2", classe: "indefinida", dePontoId: "e2", aPontoId: "p1", origem: "web", situacao: "proposta" },
    );
    const m = resumoMateriais(pr, new Map(), null, 0);
    expect(m.postes).toBe(1);
    expect(m.trechos).toBe(1);
    expect(m.comprimentoRedeM).toBeLessThan(20);
    expect(vaosLongos(pr)).toHaveLength(0);
    expect(dividirVaos(pr).projeto.pontos).toHaveLength(3);
  });
});

import { mudarSituacaoTrecho, editarPonto as _editarPonto } from "./edicao";
describe("mudarSituacaoTrecho / existente <-> proposto", () => {
  const base = () => ({
    meta: { tipoRede: "compacta" },
    pontos: [
      { id: "a", tipo: "posteCircularExistente", wgs84: { lat: 0, lng: 0 }, origem: "web" },
      { id: "b", tipo: "postePropostoo", numero: "3", wgs84: { lat: 0, lng: 0.001 }, origem: "web" },
    ],
    trechos: [{ id: "t", dePontoId: "a", aPontoId: "b", classe: "primaria", situacao: "existente", tipoRede: "nua", tipoCabo: "CA 4", origem: "web" }],
  }) as never;
  it("existente -> proposta: limpa tecnologia do trecho e cabo que não vale no projeto", () => {
    const p = mudarSituacaoTrecho(base(), "t", "proposta");
    const t = (p as { trechos: { situacao: string; tipoRede?: string; tipoCabo?: string }[] }).trechos[0];
    expect(t.situacao).toBe("proposta");
    expect(t.tipoRede).toBeUndefined();
    expect(t.tipoCabo).toBeUndefined();
  });
  it("proposta -> existente e volta", () => {
    const p1 = mudarSituacaoTrecho(base(), "t", "proposta");
    const p2 = mudarSituacaoTrecho(p1, "t", "existente");
    const t = (p2 as { trechos: { situacao: string; tipoRede?: string }[] }).trechos[0];
    expect(t.situacao).toBe("existente");
    expect(t.tipoRede).toBe("compacta");
  });
  it("ponto existente -> proposto ganha número", () => {
    const p = _editarPonto(base(), "a", { tipo: "postePropostoo" });
    const a = (p as { pontos: { id: string; numero?: string }[] }).pontos.find((x) => x.id === "a")!;
    expect(a.numero).toBe("4");
  });
});
