import { describe, expect, it } from "vitest";
import { editarDadosPrancha } from "./edicao";
import { projetoVazio } from "./model";

describe("editarDadosPrancha", () => {
  it("descarta campos vazios e grupos vazios", () => {
    const p = editarDadosPrancha(projetoVazio("x"), {
      cliente: { nome: "João", documento: "  ", endereco: "" },
      obra: { descricao: "" },
    });
    expect(p.meta.dadosPrancha).toEqual({ cliente: { nome: "João" } });
  });
  it("tudo vazio remove dadosPrancha", () => {
    const p = editarDadosPrancha(projetoVazio("x"), { cliente: { nome: "A" } });
    const q = editarDadosPrancha(p, {});
    expect(q.meta.dadosPrancha).toBeUndefined();
  });
  it("mantém o logotipo", () => {
    const p = editarDadosPrancha(projetoVazio("x"), { logo: { nome: "l.png", dataUrl: "data:image/png;base64,AA" } });
    expect(p.meta.dadosPrancha?.logo?.nome).toBe("l.png");
  });
});

import { montarZipMkf } from "../io/exportar";
import { importarMkf } from "../io/pacote";

describe("dadosPrancha no .mkf", () => {
  it("sobrevive ao salvar e reabrir (com logotipo)", async () => {
    const p = editarDadosPrancha(projetoVazio("x"), {
      cliente: { nome: "Maria" },
      responsavel: { nome: "Igor", registro: "CREA 1" },
      logo: { nome: "l.png", dataUrl: "data:image/png;base64,AAAA" },
    });
    const bytes = await montarZipMkf(p, new Map()).generateAsync({ type: "uint8array" });
    const { projeto } = await importarMkf(bytes);
    expect(projeto.meta.dadosPrancha?.cliente?.nome).toBe("Maria");
    expect(projeto.meta.dadosPrancha?.responsavel?.registro).toBe("CREA 1");
    expect(projeto.meta.dadosPrancha?.logo?.dataUrl).toBe("data:image/png;base64,AAAA");
  });
});
