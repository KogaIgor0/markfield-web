import type { CategoriaPadrao, TabelasDemanda } from "../domain/demanda";

/**
 * Tabelas de carga instalada / demanda / categorias — Neoenergia Elektro.
 * Fonte: DIS-NOR-030 Rev. 07 (aprovada em 17/04/2026) — "Fornecimento de Energia Elétrica em Tensão
 * Secundária de Distribuição a Edificações Individuais".
 *   Anexo I: Tabela 3 (categorias Elektro) e Tabela 4 (clientes rurais);
 *   Anexo II: Tabelas 5 a 19 e 22.
 * Só DADOS — as contas ficam em `domain/demanda.ts`.
 */

const XL = "XLPE/HEPR";
const FORN = "FORNECIMENTO DISTRIBUIDORA";
const CAIXA_200 = "Caixa para Medidor 200 A ou Módulo de Policarbonato";

const T3_220: CategoriaPadrao[] = [
  { id: "M1", tensao: "220/127", fases: 1, cargaFaixa: "5,1 - 10", cargaMaxKw: 10, disjuntorA: 63, conexaoAereo: "10+10 CU CONC / 16+16 AL CONC", entradaEmbutido: FORN, entradaSubterraneo: `10/10 CU ${XL}`, distribuicao: `10/10/10 CU ${XL} | 16/16/16 CU PVC`, caixa: "Monofásica ou Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 2 } },
  { id: "B0", tensao: "220/127", fases: 2, cargaFaixa: "0 - 11", cargaMaxKw: 11, disjuntorA: 50, conexaoAereo: "2x16+16 AL MULT", entradaEmbutido: FORN, entradaSubterraneo: `2x10/10 CU ${XL}`, distribuicao: `2x10/10/10 CU ${XL} | 2x16/16/16 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 2, ff: 2 }, rural: true },
  { id: "B1", tensao: "220/127", fases: 2, cargaFaixa: "11,1 - 13", cargaMaxKw: 13, disjuntorA: 63, conexaoAereo: "2x16+16 AL MULT", entradaEmbutido: FORN, entradaSubterraneo: `2x10/10 CU ${XL}`, distribuicao: `2x10/10/10 CU ${XL} | 2x16/16/16 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 2, ff: 2 } },
  { id: "T0", tensao: "220/127", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "0 - 19", demandaMaxKva: 19, disjuntorA: 50, conexaoAereo: "3x16+16 AL MULT", entradaEmbutido: FORN, entradaSubterraneo: `3x10/10 CU ${XL}`, distribuicao: `3x10/10/10 CU ${XL} | 3x16/16/16 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 1, ff: 2, tf: 5 } },
  { id: "T1", tensao: "220/127", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "19,1 - 24", demandaMaxKva: 24, disjuntorA: 63, conexaoAereo: "3x16+16 AL MULT", entradaEmbutido: FORN, entradaSubterraneo: `3x16/16 CU ${XL}`, distribuicao: `3x16/16/16 CU ${XL} | 3x25/25/16 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 2, ff: 5, tf: 20 } },
  { id: "T2", tensao: "220/127", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "24,1 - 38", demandaMaxKva: 38, disjuntorA: 100, conexaoAereo: "3x25+25 AL MULT", entradaEmbutido: `3x25/25 CU ${XL} | 3x35/35 CU PVC`, entradaSubterraneo: `3x35/35 CU ${XL}`, distribuicao: `3x35/35/16 CU ${XL} | 3x35/35/16 CU PVC`, caixa: "Polifásica* ou Caixa para Medidor 200 A ou Módulo de Policarbonato", medicao: "Direta", eletroduto: "2 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 3, ff: 7.5, tf: 25 } },
  { id: "T3", tensao: "220/127", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "38,1 - 47", demandaMaxKva: 47, disjuntorA: 125, conexaoAereo: "3x35+35 AL MULT", entradaEmbutido: `3x35/35 CU ${XL} | 3x50/50 CU PVC`, entradaSubterraneo: `3x50/50 CU ${XL}`, distribuicao: `3x50/50 CU ${XL} | 3x70/70/35 CU PVC`, caixa: CAIXA_200, medicao: "Direta", eletroduto: "2 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 7.5, ff: 10, tf: 30 } },
  { id: "T4", tensao: "220/127", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "47,1 - 57", demandaMaxKva: 57, disjuntorA: 150, conexaoAereo: "3x50+50 AL MULT", entradaEmbutido: `3x50/50 CU ${XL} | 3x70/70 CU PVC`, entradaSubterraneo: `3x70/70 CU ${XL}`, distribuicao: `3x70/70/35 CU ${XL}`, caixa: CAIXA_200, medicao: "Direta", eletroduto: "2 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 7.5, ff: 10, tf: 30 } },
  { id: "T5", tensao: "220/127", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "57,1 - 75", demandaMaxKva: 75, disjuntorA: 200, conexaoAereo: "3x70+50 AL MULT", entradaEmbutido: `3x70/70 CU ${XL}`, entradaSubterraneo: `3x95/95 CU ${XL}`, distribuicao: `3x95/95/50 CU ${XL}`, caixa: "Caixa para TC", medicao: "Indireta", eletroduto: "2 1/2 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 7.5, ff: 10, tf: 50 } },
];

const T3_380: CategoriaPadrao[] = [
  { id: "M3", tensao: "380/220", fases: 1, cargaFaixa: "10,1 - 15", cargaMaxKw: 15, disjuntorA: 63, conexaoAereo: "10+10 CU CONC / 16+16 AL CONC", entradaEmbutido: FORN, entradaSubterraneo: `16/16 CU ${XL}`, distribuicao: `16/16/16 CU ${XL} | 16/16/16 CU PVC`, caixa: "Monofásica ou Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 3 } },
  { id: "T6", tensao: "380/220", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "0 - 21", demandaMaxKva: 21, disjuntorA: 32, conexaoAereo: "3x10+10 AL MULT", entradaEmbutido: FORN, entradaSubterraneo: `3x6/6 CU ${XL}`, distribuicao: `3x6/6/6 CU ${XL} | 3x6/6/6 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 3, ff: 5, tf: 10 } },
  { id: "T7", tensao: "380/220", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "21,2 - 26", demandaMaxKva: 26, disjuntorA: 40, conexaoAereo: "3x10+10 AL MULT", entradaEmbutido: FORN, entradaSubterraneo: `3x6/6 CU ${XL}`, distribuicao: `3x6/6/6 CU ${XL} | 3x10/10/10 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 3, ff: 5, tf: 15 } },
  { id: "T8", tensao: "380/220", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "26,1 - 33", demandaMaxKva: 33, disjuntorA: 50, conexaoAereo: "3x16+16 AL MULT", entradaEmbutido: FORN, entradaSubterraneo: `3x10/10 CU ${XL}`, distribuicao: `3x10/10/10 CU ${XL} | 3x16/16/16 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 3, ff: 5, tf: 20 } },
  { id: "T9", tensao: "380/220", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "33,1 - 40", demandaMaxKva: 40, disjuntorA: 63, conexaoAereo: "3x16+16 AL MULT", entradaEmbutido: FORN, entradaSubterraneo: `3x16/16 CU ${XL}`, distribuicao: `3x16/16/16 CU ${XL} | 3x16/16/16 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 5, ff: 10, tf: 30 } },
  { id: "T10", tensao: "380/220", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "40,1 - 52", demandaMaxKva: 52, disjuntorA: 80, conexaoAereo: "3x25+25 AL MULT", entradaEmbutido: `3x16/16 CU ${XL} | 3x25/25 CU PVC`, entradaSubterraneo: `3x25/25 CU ${XL}`, distribuicao: `3x25/25/16 CU ${XL} | 3x25/25/16 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "2 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 5, ff: 10, tf: 30 } },
  { id: "T11", tensao: "380/220", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "52,1 - 66", demandaMaxKva: 66, disjuntorA: 100, conexaoAereo: "3x35+35 AL MULT", entradaEmbutido: `3x25/25 CU ${XL} | 3x35/35 CU PVC`, entradaSubterraneo: `3x35/35 CU ${XL}`, distribuicao: `3x35/35/16 CU ${XL}`, caixa: CAIXA_200, medicao: "Direta", eletroduto: "2 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 7.5, ff: 12, tf: 30 } },
  { id: "T12", tensao: "380/220", fases: 3, cargaFaixa: "0 - 75", cargaMaxKw: 75, demandaFaixa: "66,1 - 75", demandaMaxKva: 75, disjuntorA: 125, conexaoAereo: "3x50+50 AL MULT", entradaEmbutido: `3x50/50 CU ${XL} | 3x70/70 CU PVC`, entradaSubterraneo: `3x50/50 CU ${XL}`, distribuicao: `3x50/50/25 CU ${XL} | 3x70/70/35 CU PVC`, caixa: CAIXA_200, medicao: "Direta", eletroduto: "2 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 7.5, ff: 12, tf: 50 } },
];

/** Tabela 4 — clientes rurais (regiões específicas da Elektro). */
const T4_RURAL: CategoriaPadrao[] = [
  { id: "B3", tensao: "230/115", fases: 2, cargaFaixa: "0 - 14", cargaMaxKw: 14, disjuntorA: 63, conexaoAereo: "2x16+16 AL MULT", entradaEmbutido: FORN, distribuicao: `2x16/16/16 CU ${XL}`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 2 }, rural: true },
  { id: "B4", tensao: "380/220", fases: 2, cargaFaixa: "0 - 23", cargaMaxKw: 23, disjuntorA: 63, conexaoAereo: "2x16+16 AL MULT", entradaEmbutido: FORN, distribuicao: `2x10/10/10 CU ${XL} | 2x16/16/16 CU PVC`, caixa: "Polifásica", medicao: "Direta", eletroduto: "1 1/4 pol.", aterramentoEletroduto: "3/4 pol.", limMotorCv: { fn: 5 }, rural: true },
];

const faixasT22 = (...f: Array<[number, number]>) => ({ faixas: f });
const U = Infinity;

export const DEMANDA_ELEKTRO: TabelasDemanda = {
  fonte: "DIS-NOR-030 Rev. 07",
  tensaoPadrao: "220/127",
  // 6.26.2.1
  eletrodomesticosW: { torneira: 3000, chuveiro: 4000, lavarRoupas: 1500, lavaLouca: 2000, secadora: 2500, microondas: 1500, fornoEletrico: 1500, ferro: 1000 },
  // Tabela 5 — [área < X m², tomadas 100 W, tomadas de cozinha 600 W]
  tomadasPorArea: [
    [8, 1, 1], [15, 3, 1], [20, 4, 2], [30, 5, 2], [50, 6, 3], [70, 7, 3], [90, 8, 3],
    [110, 9, 3], [140, 10, 3], [170, 11, 3], [200, 12, 3], [220, 13, 3], [250, 14, 3],
  ],
  areaMaxTabelaM2: 250,
  tomadaW: 100,
  tomadaCozinhaW: 600,
  iluminacaoPorComodoW: 100,
  // Tabela 6
  fdTomadasIlumRes: [[1, 0.86], [2, 0.75], [3, 0.66], [4, 0.59], [5, 0.52], [6, 0.45], [7, 0.4], [8, 0.35], [9, 0.31], [10, 0.27], [U, 0.24]],
  // Tabela 7
  fdChuveiros: [[1, 1], [2, 1], [3, 0.84], [4, 0.76], [5, 0.7], [6, 0.65], [7, 0.6], [8, 0.57], [9, 0.54], [10, 0.52], [11, 0.49], [12, 0.48], [13, 0.46], [14, 0.45], [15, 0.44], [16, 0.43], [17, 0.42], [18, 0.41], [19, 0.4], [20, 0.4], [21, 0.39], [22, 0.39], [23, 0.39], [24, 0.38], [25, 0.38], [U, 0.38]],
  // Tabela 8
  fdBoiler: [[1, 1], [2, 0.72], [3, 0.62], [U, 0.62]],
  // Tabela 9
  fdGrupoD: [[1, 1], [4, 0.7], [6, 0.6], [U, 0.5]],
  // Tabela 10
  fdFogoes: [[1, 1], [2, 0.6], [3, 0.48], [4, 0.4], [5, 0.37], [6, 0.35], [7, 0.33], [8, 0.32], [9, 0.31], [11, 0.3], [15, 0.28], [U, 0.26]],
  // Tabela 11
  condicionadores: [
    { btu: 7500, va: 1100, w: 900 }, { btu: 9000, va: 1550, w: 1300 }, { btu: 10000, va: 1650, w: 1400 },
    { btu: 12000, va: 1900, w: 1600 }, { btu: 15000, va: 2100, w: 1900 }, { btu: 18000, va: 2860, w: 2600 },
    { btu: 21000, va: 3080, w: 2800 }, { btu: 30000, va: 4000, w: 3800 }, { btu: 41000, va: 5500, w: 5000 },
    { btu: 60000, va: 9000, w: 7500 },
  ],
  // Tabela 12
  fdArComercial: [[10, 1], [20, 0.9], [30, 0.82], [40, 0.8], [50, 0.77], [75, 0.75], [100, 0.75], [U, 0.75]],
  fdArResidencial: [[10, 1], [20, 0.86], [30, 0.8], [40, 0.78], [50, 0.75], [75, 0.7], [100, 0.65], [U, 0.6]],
  // Tabela 13
  fdVE: [[10, 1], [20, 0.9], [30, 0.82], [40, 0.8], [50, 0.77], [U, 0.75]],
  // Tabela 16
  fdBombas: [[1, 1], [2, 0.56], [3, 0.47], [U, 0.39]],
  // Tabelas 14 e 15
  fdMotores: { maior: 1, demais: 0.5 },
  fdEspeciais: { maior: 1, demais: 0.6 },
  // Tabela 18 — motores monofásicos (potência absorvida W / VA)
  motoresMono: [
    { cv: 0.25, w: 420, va: 660 }, { cv: 1 / 3, w: 510, va: 770 }, { cv: 0.5, w: 790, va: 1180 }, { cv: 0.75, w: 900, va: 1340 },
    { cv: 1, w: 1140, va: 1560 }, { cv: 1.5, w: 1670, va: 2350 }, { cv: 2, w: 2170, va: 2970 }, { cv: 3, w: 3220, va: 4070 },
    { cv: 5, w: 5110, va: 6160 }, { cv: 7.5, w: 7070, va: 8840 }, { cv: 10, w: 9310, va: 11640 }, { cv: 12.5, w: 11580, va: 14940 },
    { cv: 15, w: 13720, va: 16940 },
  ],
  // Tabela 19 — motores trifásicos
  motoresTri: [
    { cv: 1 / 3, w: 390, va: 650 }, { cv: 0.5, w: 580, va: 870 }, { cv: 0.75, w: 830, va: 1260 }, { cv: 1, w: 1050, va: 1520 },
    { cv: 1.5, w: 1540, va: 2170 }, { cv: 2, w: 1950, va: 2700 }, { cv: 3, w: 2950, va: 4040 }, { cv: 4, w: 3720, va: 5030 },
    { cv: 5, w: 4510, va: 6020 }, { cv: 7.5, w: 6570, va: 8650 }, { cv: 10, w: 8890, va: 11540 }, { cv: 12.5, w: 10850, va: 14090 },
    { cv: 15, w: 12820, va: 16650 }, { cv: 20, w: 17010, va: 22100 }, { cv: 25, w: 20920, va: 25830 }, { cv: 30, w: 25030, va: 30520 },
    { cv: 40, w: 33380, va: 39740 }, { cv: 50, w: 40930, va: 48730 }, { cv: 60, w: 49420, va: 58150 }, { cv: 75, w: 61440, va: 72280 },
    { cv: 100, w: 81230, va: 95560 }, { cv: 125, w: 100670, va: 117050 }, { cv: 150, w: 120090, va: 141290 }, { cv: 200, w: 161650, va: 190180 },
  ],
  // Tabela 22 — carga mínima (W/m²) e fatores de demanda (iluminação + tomadas, uso não residencial)
  tabela22: {
    auditorio: { rotulo: "Auditório, salões de exposição e semelhantes", wm2: 10, fd: faixasT22([U, 1]) },
    bancoLoja: { rotulo: "Bancos, lojas e semelhantes", wm2: 30, fd: faixasT22([U, 1]) },
    barbearia: { rotulo: "Barbearia, salões de beleza e semelhantes", wm2: 30, fd: faixasT22([U, 1]) },
    clubes: { rotulo: "Clubes e semelhantes", wm2: 20, fd: faixasT22([U, 1]) },
    escolas: { rotulo: "Escolas e semelhantes", wm2: 30, fd: faixasT22([12, 1], [U, 0.5]) },
    escritorios: { rotulo: "Escritórios (edifícios)", wm2: 30, fd: faixasT22([20, 1], [U, 0.7]) },
    adminEdificios: { rotulo: "Administração de edifícios de uso coletivo", wm2: 5, fd: { split: { ilum: 1, tom: 0.5 } } },
    garagens: { rotulo: "Garagens comerciais e semelhantes", wm2: 5, fd: faixasT22([U, 1]) },
    hospitais: { rotulo: "Hospitais e semelhantes", wm2: 20, fd: faixasT22([50, 0.4], [U, 0.2]) },
    hoteis: { rotulo: "Hotéis e semelhantes", wm2: 20, fd: faixasT22([20, 0.5], [U, 0.4]) },
    igrejas: { rotulo: "Igrejas e semelhantes", wm2: 10, fd: faixasT22([U, 1]) },
    industrias: { rotulo: "Indústrias (carga declarada)", fd: faixasT22([U, 1]) },
    restaurantes: { rotulo: "Restaurantes e semelhantes", wm2: 20, fd: faixasT22([U, 1]) },
  },
  fp: {
    iluminacao: { incandescente: 1, fluorescente: 0.95, led: 0.8 },
    tomadas: 1,
    // 6.27.4: "0,92, ou conforme especificado pelo fabricante". Atenção: o Exemplo 3 da própria norma usa 1,00
    // para este grupo. Mantido o valor do texto normativo (mais conservador) — confirmar com a Neoenergia.
    grupoD: 0.92,
    motorPadrao: 0.85,
  },
  veDefaultW: 3300,
  limites: {
    cargaMaxKw: 75,
    estudoRedeKw: 25,
    estudoVeKw: 20,
    perturbadorFaixaKw: [50, 75],
    motorTrifPerturbadorCv: 30,
    soldaTransfKva: { "220/127": 10, "230/115": 10, "380/220": 15 },
    raiosXKva: 20,
  },
  categorias: [...T3_220, ...T3_380, ...T4_RURAL],
};
