import { describe, expect, it } from "vitest";
import type { CargasPadrao, ItemCarga } from "./model";
import { calcularDemanda, enquadrar, enquadrarTodas, parseTensao, type TabelasDemanda } from "./demanda";
import { DEMANDA_ELEKTRO } from "../packs/elektroDemanda";
import { PACK_ELEKTRO } from "../packs/elektro";

/** Exemplos resolvidos da DIS-NOR-030 Rev. 07 (itens 6.28.2). */
let n = 0;
const it_ = (tipo: ItemCarga["tipo"], qtd: number, extra: Partial<ItemCarga> = {}): ItemCarga => ({ id: `i${++n}`, tipo, qtd, ...extra });
// O Exemplo 3 da norma usa FP = 1,00 no grupo (d); o texto 6.27.4 diz 0,92. Os testes do exemplo usam 1,00.
const T_EX3: TabelasDemanda = { ...DEMANDA_ELEKTRO, fp: { ...DEMANDA_ELEKTRO.fp, grupoD: 1 } };

describe("demanda — DIS-NOR-030 Rev. 07", () => {
  it("o pacote Elektro traz as tabelas", () => {
    expect(PACK_ELEKTRO.demanda).toBe(DEMANDA_ELEKTRO);
    expect(DEMANDA_ELEKTRO.categorias.map((c) => c.id)).toEqual(
      ["M1", "B0", "B1", "T0", "T1", "T2", "T3", "T4", "T5", "M3", "T6", "T7", "T8", "T9", "T10", "T11", "T12", "B3", "B4"],
    );
  });

  it("Exemplo 1: residência 40 m², 4 cômodos, chuveiro + ferro → 7,8 kW → M1", () => {
    const c: CargasPadrao = { uso: "residencial", areaM2: 40, comodos: 4, itens: [it_("chuveiro", 1), it_("ferro", 1)] };
    const r = calcularDemanda(c, DEMANDA_ELEKTRO);
    expect(r.cargaInstaladaKw).toBeCloseTo(7.8, 6);
    const m = enquadrar(r, DEMANDA_ELEKTRO, "220/127", 1);
    expect(m.categoria?.id).toBe("M1");
    // 380/220: a norma cita M2/M3 (a depender da distribuidora); a Elektro lista M3
    expect(enquadrar(r, DEMANDA_ELEKTRO, "380/220", 1).categoria?.id).toBe("M3");
  });

  it("Exemplo 2: 115 m², 10 cômodos, 2 chuveiros, torneira, secadora → 17,3 kW", () => {
    const c: CargasPadrao = {
      uso: "residencial", areaM2: 115, comodos: 10,
      itens: [it_("chuveiro", 2), it_("torneira", 1), it_("secadora", 1)],
    };
    const r = calcularDemanda(c, DEMANDA_ELEKTRO);
    expect(r.cargaInstaladaKw).toBeCloseTo(17.3, 6);
    const [m, b, t] = enquadrarTodas(r, DEMANDA_ELEKTRO, "220/127");
    expect(m.categoria).toBeUndefined(); // > 10 kW
    expect(b.categoria).toBeUndefined(); // B1 só vai a 13 kW na tabela da Elektro
    expect(t.categoria?.id).toBe("T0");
    expect(enquadrar(r, DEMANDA_ELEKTRO, "380/220", 3).categoria?.id).toBe("T6");
    // cliente rural em 380/220: B4 (0–23 kW) atende
    expect(enquadrar(r, DEMANDA_ELEKTRO, "380/220", 2, true).categoria?.id).toBe("B4");
    expect(enquadrar(r, DEMANDA_ELEKTRO, "380/220", 2, false).categoria).toBeUndefined();
  });

  it("Exemplo 3: carga 36,1 kW, D ≈ 25,9 kVA → T2 (220/127) ou T7 (380/220)", () => {
    const c: CargasPadrao = {
      uso: "residencial", areaM2: 180, comodos: 12,
      itens: [
        it_("arCondicionado", 2, { btu: 15000 }), it_("chuveiro", 4), it_("torneira", 1), it_("ferro", 1),
        it_("fornoEletrico", 1), it_("lavaLouca", 1), it_("secadora", 1), it_("motor", 2, { cv: 1, trifasico: true }),
      ],
    };
    const r = calcularDemanda(c, T_EX3);
    expect(r.cargaInstaladaKw).toBeCloseTo(36.1, 6);
    expect(r.parcelasKva.a).toBeCloseTo(2.184, 3);
    expect(r.parcelasKva.b).toBeCloseTo(13.0, 6);
    expect(r.parcelasKva.d).toBeCloseTo(4.2, 6);
    expect(r.parcelasKva.f).toBeCloseTo(4.2, 6);
    expect(r.parcelasKva.g).toBeCloseTo(2.28, 6); // norma arredonda para 2,30
    expect(r.demandaKva).toBeGreaterThan(25.8);
    expect(r.demandaKva).toBeLessThan(26.0);
    expect(enquadrar(r, T_EX3, "220/127", 3).categoria?.id).toBe("T2");
    expect(enquadrar(r, T_EX3, "380/220", 3).categoria?.id).toBe("T7");
    // não cabe em mono/bifásico
    expect(enquadrar(r, T_EX3, "220/127", 1).categoria).toBeUndefined();
    expect(enquadrar(r, T_EX3, "220/127", 2).categoria).toBeUndefined();
    // com o FP 0,92 do texto 6.27.4 a demanda sobe (≈26,3 kVA) e o 380/220 passa a T8
    const r92 = calcularDemanda(c, DEMANDA_ELEKTRO);
    expect(r92.demandaKva).toBeGreaterThan(26.0);
    expect(enquadrar(r92, DEMANDA_ELEKTRO, "380/220", 3).categoria?.id).toBe("T8");
  });

  it("Exemplo 4: indústria 64,02 kW, D ≈ 60,3 kVA → T5 (220/127) ou T11 (380/220)", () => {
    const c: CargasPadrao = {
      uso: "industrial", categoriaT22: "industrias",
      ilumIncW: 3000 + 240, ilumFluorW: 960,
      itens: [
        it_("chuveiro", 1), it_("arCondicionado", 2, { btu: 15000 }),
        it_("motor", 1, { cv: 10, trifasico: true }), it_("motor", 2, { cv: 7.5, trifasico: true }),
        it_("motor", 3, { cv: 5, trifasico: true }), it_("motor", 4, { cv: 1 }), it_("motor", 2, { cv: 2, trifasico: true }),
        it_("equipEspecial", 2, { potW: 4000, fp: 0.5, descricao: "Máquina de solda a transformador" }),
      ],
    };
    const r = calcularDemanda(c, DEMANDA_ELEKTRO);
    expect(r.cargaInstaladaKw).toBeCloseTo(64.02, 6);
    expect(r.parcelasKva.a).toBeCloseTo(4.25, 2);
    expect(r.parcelasKva.b).toBeCloseTo(4.0, 6);
    expect(r.parcelasKva.f).toBeCloseTo(4.2, 6);
    expect(r.parcelasKva.g).toBeCloseTo(35.04, 2); // norma: 35,05
    expect(r.parcelasKva.h).toBeCloseTo(12.8, 6);
    expect(r.demandaKva).toBeCloseTo(60.29, 1);
    expect(enquadrar(r, DEMANDA_ELEKTRO, "220/127", 3).categoria?.id).toBe("T5");
    expect(enquadrar(r, DEMANDA_ELEKTRO, "380/220", 3).categoria?.id).toBe("T11");
  });

  it("maior motor limita a categoria (T0 aceita 5 cv trifásico, não 7,5 cv)", () => {
    const base = (cv: number): CargasPadrao => ({ uso: "comercial", ilumLedW: 2000, tomadasW: 1000, itens: [it_("motor", 1, { cv, trifasico: true })] });
    expect(enquadrar(calcularDemanda(base(5), DEMANDA_ELEKTRO), DEMANDA_ELEKTRO, "220/127", 3).categoria?.id).toBe("T0");
    const r = calcularDemanda(base(7.5), DEMANDA_ELEKTRO);
    expect(r.demandaKva).toBeLessThan(19);
    expect(enquadrar(r, DEMANDA_ELEKTRO, "220/127", 3).categoria?.id).toBe("T1"); // T1 aceita até 20 cv
  });

  it("avisos de limites: > 75 kW, > 25 kW, recarga, motor perturbador", () => {
    const grande: CargasPadrao = { uso: "industrial", itens: [it_("motor", 2, { cv: 50, trifasico: true })] };
    const r = calcularDemanda(grande, DEMANDA_ELEKTRO);
    expect(r.cargaInstaladaKw).toBeGreaterThan(75);
    expect(r.avisos.some((a) => a.nivel === "erro" && /75 kW/.test(a.texto))).toBe(true);
    expect(r.avisos.some((a) => /6\.2\.3/.test(a.texto))).toBe(true);

    const sig = calcularDemanda({ uso: "residencial", areaM2: 180, comodos: 12, itens: [it_("chuveiro", 4), it_("veiculoEletrico", 1)] }, DEMANDA_ELEKTRO);
    expect(sig.avisos.some((a) => /estudo da rede/.test(a.texto))).toBe(true);
    expect(sig.linhas.find((l) => l.grupo === "j")!.cargaW).toBe(3300);
  });

  it("área > 250 m² exige tomadas declaradas; tomadas declaradas maiores prevalecem", () => {
    const sem = calcularDemanda({ uso: "residencial", areaM2: 300, comodos: 10 }, DEMANDA_ELEKTRO);
    expect(sem.avisos.some((a) => /declare o nº de tomadas/.test(a.texto))).toBe(true);
    const com = calcularDemanda({ uso: "residencial", areaM2: 300, comodos: 10, tomadasDeclaradas: 20 }, DEMANDA_ELEKTRO);
    expect(com.cargaInstaladaKw).toBeCloseTo((20 * 100 + 3 * 600 + 10 * 100) / 1000, 6);
    const maior = calcularDemanda({ uso: "residencial", areaM2: 40, comodos: 4, tomadasDeclaradas: 10 }, DEMANDA_ELEKTRO);
    expect(maior.cargaInstaladaKw).toBeCloseTo((10 * 100 + 3 * 600 + 400) / 1000, 6);
  });

  it("parseTensao", () => {
    expect(parseTensao("380/220 V", "220/127")).toBe("380/220");
    expect(parseTensao("230/115", "220/127")).toBe("230/115");
    expect(parseTensao("220/127 V", "380/220")).toBe("220/127");
    expect(parseTensao(undefined, "220/127")).toBe("220/127");
  });
});
