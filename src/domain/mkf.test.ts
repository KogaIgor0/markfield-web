import { describe, it, expect } from "vitest";
import { ehPontoDeRede, ehTipoExistente, projetoVazio, tipoPontoDeApp, type Ponto } from "./model";
import { mesclarProjetos } from "./merge";
import { novoId } from "./ids";
import { montarMkf, serializarMkf, lerMkf } from "./mkf";

describe("contrato .mkf", () => {
  it("faz round-trip de um projeto preservando os IDs", () => {
    const projeto = projetoVazio("Extensão Rural Teste");
    projeto.meta.concessionaria = "neoenergia";

    const poste: Ponto = {
      id: novoId("pt"),
      tipo: "postePropostoo", // sic — grafia do app, deve sobreviver ao round-trip
      numero: "001",
      wgs84: { lat: -15.8, lng: -47.9 },
      origem: "campo",
      precisaoM: 3.2,
    };
    projeto.pontos.push(poste);

    const payload = montarMkf(projeto, "markfield-web/0.1.0-test");
    const { manifestJson, projetoJson } = serializarMkf(payload);
    const lido = lerMkf(manifestJson, projetoJson);

    expect(lido.projeto.pontos).toHaveLength(1);
    expect(lido.projeto.pontos[0].id).toBe(poste.id);
    expect(lido.projeto.pontos[0].tipo).toBe("postePropostoo");
    expect(lido.projeto.meta.concessionaria).toBe("neoenergia");
    expect(lido.manifest.mkfVersion).toBe("1.0.0");
  });

  it("rejeita um projeto com schemaVersion não suportado", () => {
    const projeto = projetoVazio("X");
    const payload = montarMkf(projeto, "teste");
    const { manifestJson, projetoJson } = serializarMkf(payload);
    const corrompido = projetoJson.replace('"schemaVersion": 1', '"schemaVersion": 99');
    expect(() => lerMkf(manifestJson, corrompido)).toThrow(/schemaVersion/);
  });

  it("gera IDs únicos", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => novoId()));
    expect(ids.size).toBe(1000);
  });
});

describe("adendo app v1.1.8 (.mkf aditivo)", () => {
  const TIPOS = [
    "postePropostoo",
    "generico",
    "transformador",
    "posteDuploTProposto",
    "posteCircularExistente",
    "posteDuploTExistente",
    "posteMadeira",
    "transformadorExistente",
    "chaveFusivelProposta",
    "chaveFusivelExistente",
  ] as const;

  function projetoDoApp() {
    const projeto = projetoVazio("Levantamento");
    projeto.meta.projetoId = "prj_abc123";
    projeto.meta.tipo = "levantamento";
    TIPOS.forEach((tipo, i) => {
      projeto.pontos.push({
        id: `pt_${i}`,
        tipo,
        numero: String(i + 1),
        wgs84: { lat: -22.9 + i * 0.0005, lng: -47.0 },
        origem: "campo",
      });
    });
    projeto.trechos.push(
      { id: "tr_a_0", classe: "indefinida", dePontoId: "pt_0", aPontoId: "pt_3", origem: "campo", situacao: "proposta" },
      { id: "tr_b_0", classe: "indefinida", dePontoId: "pt_4", aPontoId: "pt_9", origem: "campo", situacao: "existente" },
    );
    projeto.fotos.push({
      id: "ft_1",
      arquivo: "fotos/Foto1.jpg",
      wgs84: { lat: -22.9, lng: -47.0 },
      rumoGraus: 137.5,
    });
    projeto.notas = [
      { id: "nt_1", wgs84: { lat: -22.91, lng: -47.01 }, texto: "Cerca com porteira", criadaEm: "2026-12-10T10:00:00.000Z" },
    ];
    return projeto;
  }

  it("round-trip: um ponto de cada tipo, situacao, rumoGraus, notas e meta voltam idênticos", () => {
    const original = projetoDoApp();
    const { manifestJson, projetoJson } = serializarMkf(montarMkf(original, "markfield-web/test"));
    const lido = lerMkf(manifestJson, projetoJson).projeto;
    expect(lido.pontos.map((p) => p.tipo)).toEqual([...TIPOS]);
    expect(lido.trechos.map((t) => t.situacao)).toEqual(["proposta", "existente"]);
    expect(lido.fotos[0].rumoGraus).toBe(137.5);
    expect(lido.notas).toEqual(original.notas);
    expect(lido.meta.projetoId).toBe("prj_abc123");
    expect(lido.meta.tipo).toBe("levantamento");
    // 2º ciclo (salvar de novo) não altera nada.
    const { manifestJson: m2, projetoJson: p2 } = serializarMkf(montarMkf(lido, "markfield-web/test"));
    expect(JSON.parse(p2)).toEqual(JSON.parse(projetoJson));
    expect(JSON.parse(m2).mkfVersion).toBe("1.0.0");
  });

  it("tipo desconhecido vira genérico no Web, sem perder o ponto, e volta intacto no re-export", () => {
    const projeto = projetoVazio("X");
    projeto.pontos.push({ id: "pt_x", tipo: "postePropostoo", wgs84: { lat: -1, lng: -1 }, origem: "campo" });
    const { manifestJson, projetoJson } = serializarMkf(montarMkf(projeto, "t"));
    const json = JSON.parse(projetoJson);
    json.pontos[0].tipo = "religadorFuturo";
    const lido = lerMkf(manifestJson, JSON.stringify(json)).projeto;
    expect(lido.pontos).toHaveLength(1);
    expect(lido.pontos[0].tipo).toBe("generico");
    const saida = JSON.parse(serializarMkf(montarMkf(lido, "t")).projetoJson);
    expect(saida.pontos[0].tipo).toBe("religadorFuturo");
    expect(saida.pontos[0].tipoOriginal).toBeUndefined();
  });

  it("todos os tipos, exceto genérico, são pontas de rede; existentes são marcados", () => {
    expect(TIPOS.filter((t) => !ehPontoDeRede(t))).toEqual(["generico"]);
    expect(TIPOS.filter((t) => ehTipoExistente(t))).toEqual([
      "posteCircularExistente",
      "posteDuploTExistente",
      "posteMadeira",
      "transformadorExistente",
      "chaveFusivelExistente",
    ]);
    expect(tipoPontoDeApp("posteMadeira")).toBe("posteMadeira");
    expect(tipoPontoDeApp("Chave fusível existente")).toBe("chaveFusivelExistente");
  });

  it("mesclar projetos une as notas por id e mantém as da base", () => {
    const base = projetoDoApp();
    const novo = projetoDoApp();
    novo.notas = [
      { id: "nt_1", wgs84: { lat: 0, lng: 0 }, texto: "alterada" },
      { id: "nt_2", wgs84: { lat: -22.92, lng: -47.02 }, texto: "nova" },
    ];
    const { projeto } = mesclarProjetos(base, novo);
    expect(projeto.notas?.map((n) => n.id)).toEqual(["nt_1", "nt_2"]);
    expect(projeto.notas?.[0].texto).toBe("Cerca com porteira");
    expect(projeto.meta.projetoId).toBe("prj_abc123");
  });
});

describe("rede do app: linha solta e trechos só com ids", () => {
  it("reconstruirRede liga postes de TODOS os tipos de rede (existentes inclusive)", async () => {
    const { reconstruirRede } = await import("./reconstruir");
    const pr = projetoVazio("L");
    const tipos = ["transformadorExistente", "posteDuploTExistente", "posteCircularExistente", "chaveFusivelProposta", "postePropostoo"] as const;
    tipos.forEach((t, i) =>
      pr.pontos.push({ id: `p${i}`, tipo: t, wgs84: { lat: -20.43 + i * 0.0005, lng: -49.97 }, origem: "campo" }),
    );
    pr.trechos.push({
      id: "ln",
      classe: "indefinida",
      estilo: "rede",
      origem: "campo",
      caminho: pr.pontos.map((p) => p.wgs84),
    });
    const r = reconstruirRede(pr);
    expect(r.trechosCriados).toBe(4);
    expect(r.projeto.trechos.every((t) => t.dePontoId && t.aPontoId)).toBe(true);
  });

  it("trecho só com dePontoId/aPontoId tem caminho desenhável", async () => {
    const { caminhoDoTrecho, mapaDePontos } = await import("./trechos");
    const pr = projetoVazio("T");
    pr.pontos.push(
      { id: "a", tipo: "posteMadeira", wgs84: { lat: 1, lng: 1 }, origem: "campo" },
      { id: "b", tipo: "posteMadeira", wgs84: { lat: 2, lng: 2 }, origem: "campo" },
    );
    const t = { id: "t", classe: "indefinida" as const, dePontoId: "a", aPontoId: "b", origem: "campo" as const };
    expect(caminhoDoTrecho(t, mapaDePontos(pr))).toEqual([{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }]);
  });
});

describe("tipoPontoDeApp — rótulos do KML do app", () => {
  it("mapeia os rótulos por extenso", () => {
    expect(tipoPontoDeApp("Poste Circular Proposto")).toBe("postePropostoo");
    expect(tipoPontoDeApp("Poste Circular Existente")).toBe("posteCircularExistente");
    expect(tipoPontoDeApp("Poste Duplo T Proposto")).toBe("posteDuploTProposto");
    expect(tipoPontoDeApp("Poste Duplo T Existente")).toBe("posteDuploTExistente");
    expect(tipoPontoDeApp("Transformador Proposto")).toBe("transformador");
    expect(tipoPontoDeApp("Transformador Existente")).toBe("transformadorExistente");
    expect(tipoPontoDeApp("Chave Fusível Proposta")).toBe("chaveFusivelProposta");
    expect(tipoPontoDeApp("Poste de Madeira")).toBe("posteMadeira");
    expect(tipoPontoDeApp("Genérico")).toBe("generico");
  });
});

describe("padrão de entrada no .mkf", () => {
  it("preserva o ponto e os dados da solicitação num round-trip", async () => {
    const { adicionarPonto, editarPonto } = await import("./edicao");
    const a = adicionarPonto(projetoVazio("t"), "padraoEntrada", { lat: -20, lng: -49 });
    const p = editarPonto(a.projeto, a.id, { padrao: { solicitacao: "123/2026", categoria: "B2", demandaKva: 8.5, fases: 2 } });
    const { manifestJson, projetoJson } = serializarMkf(montarMkf(p, "teste"));
    const lido = lerMkf(manifestJson, projetoJson).projeto.pontos[0];
    expect(lido.tipo).toBe("padraoEntrada");
    expect(lido.tipoOriginal).toBeUndefined();
    expect(lido.padrao).toEqual({ solicitacao: "123/2026", categoria: "B2", demandaKva: 8.5, fases: 2 });
  });
});

describe("padrão de entrada — lista de cargas no .mkf", () => {
  it("preserva padrao.cargas no round-trip", () => {
    const projeto = projetoVazio("t");
    const pt: Ponto = {
      id: novoId("pt"),
      tipo: "padraoEntrada",
      wgs84: { lat: -20, lng: -49 },
      origem: "web",
      padrao: {
        categoria: "T2",
        cargas: { uso: "residencial", areaM2: 180, comodos: 12, itens: [{ id: "i1", tipo: "motor", qtd: 2, cv: 1, trifasico: true }] },
      },
    };
    projeto.pontos.push(pt);
    const { manifestJson, projetoJson } = serializarMkf(montarMkf(projeto, "teste"));
    const q = lerMkf(manifestJson, projetoJson).projeto.pontos[0];
    expect(q.padrao?.cargas?.areaM2).toBe(180);
    expect(q.padrao?.cargas?.itens?.[0]).toEqual({ id: "i1", tipo: "motor", qtd: 2, cv: 1, trifasico: true });
  });
});

import { semDadosBdgd } from "./prancha";
describe("BDGD é só consulta: não fica no projeto", () => {
  const L = (lat: number) => ({ lat, lng: -49 });
  const area = {
    bbox: { norte: -20, sul: -20.1, leste: -49, oeste: -49.1 },
    postesBdgd: [{ wgs84: L(-20.01) }, { wgs84: L(-20.02), manual: true }],
    segmentosMT: [{ de: L(-20.01), ate: L(-20.02) }],
    trafos: [{ wgs84: L(-20.03), label: "TR" }],
  };
  it("semDadosBdgd descarta o capturado e mantém bbox e itens manuais", () => {
    const r = semDadosBdgd(area)!;
    expect(r.bbox).toEqual(area.bbox);
    expect(r.postesBdgd).toHaveLength(1);
    expect(r.postesBdgd[0].manual).toBe(true);
    expect(r.segmentosMT).toHaveLength(0);
    expect(r.trafos).toHaveLength(0);
  });
  it("sem bbox nem itens manuais não sobra área", () => {
    expect(semDadosBdgd({ postesBdgd: [{ wgs84: L(-20) }], segmentosMT: [], trafos: [] })).toBeUndefined();
    expect(semDadosBdgd(undefined)).toBeUndefined();
  });
  it("gravar e reabrir o .mkf não leva dados da BDGD", () => {
    const p = { ...projetoVazio("t"), areaBdgd: area };
    const { manifestJson, projetoJson } = serializarMkf(montarMkf(p, "teste"));
    const salvo = JSON.parse(projetoJson);
    expect(salvo.areaBdgd.segmentosMT).toHaveLength(0);
    expect(salvo.areaBdgd.trafos).toHaveLength(0);
    // projeto ANTIGO (com BDGD capturada) ao abrir já vem limpo
    const antigo = JSON.stringify({ ...JSON.parse(JSON.stringify(p)), schemaVersion: 1 });
    const lido = lerMkf(manifestJson, antigo).projeto;
    expect(lido.areaBdgd?.segmentosMT).toHaveLength(0);
    expect(lido.areaBdgd?.postesBdgd).toHaveLength(1);
  });
});
