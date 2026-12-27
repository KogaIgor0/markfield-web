import { ehTipoTrafo, type TipoPonto } from "../domain/model";
import type { TabelasDemanda } from "../domain/demanda";
import { DEMANDA_ELEKTRO } from "./elektroDemanda";

/**
 * Domain Pack — Neoenergia Elektro (SP). Fonte única de TODOS os valores
 * normativos e de catálogo específicos desta distribuidora.
 *
 * Princípio Motor × Pacote: o motor (domain/) contém a lógica; o pacote
 * contém os dados (camadas DXF, constantes da norma, catálogos). Trocar de
 * distribuidora = trocar de pacote; o motor não muda.
 *
 * Normas de origem:
 *  - DIS-NOR-012 rev.08  (critérios gerais rede de distribuição aérea — §6.5, §6.12–§6.13, Tab.14, Tab.20, Anexo X)
 *  - DIS-NOR-013 rev.08  (rede compacta MT — estruturas, cabos, amarração, estai)
 *  - DIS-NOR-018 rev.01  (estruturas rede nua até 36,2 kV — trações rurais a confirmar)
 *  - DIS-ETE-011 rev.06  (catálogo de postes de concreto armado)
 *  - ND-25               (cálculo mecânico: R = √(F₁²+F₂²+2·F₁·F₂·cos β))
 */

// ─── DXF ─────────────────────────────────────────────────────────────────────

export interface CamadaDxf {
  nome: string;
  /** Cor ACI (índice de cor do AutoCAD). */
  cor: number;
}

// ─── Cabos ───────────────────────────────────────────────────────────────────

/** Condição de vento/zona — escolhe a coluna da tabela de tração. */
export type CondicaoVento = "urbana" | "rural_alto" | "rural_medio_baixo";

export interface CaboEntry {
  /** Código no sistema (ex.: "A35P"). */
  codigo: string;
  /** Rótulo legível (ex.: "A35P — 35 mm² coberto 15 kV"). */
  rotulo: string;
  secaoMm2: number;
  tensaoKv: number;
  /** Diâmetro nominal do cabo (mm) — DIS-NOR-013 Anexo I Tab.2. */
  diametroMm: number;
  /**
   * Diâmetro da cordoalha metálica (mm) — usado no rótulo da prancha:
   * "3xA35P(7,94) - 15 kV". Específico por distribuidora/norma.
   */
  cordoalhaDiametroMm?: number;
  /** Carga de ruptura do condutor (daN). */
  rupturaDaN: number;
  /** Tração de projeto H (daN) por condição, vão de referência 50 m (Tab.7–9). */
  tracaoDaN: Record<CondicaoVento, number>;
  /**
   * Tração REDUZIDA (daN) para vão "frouxo" de transferência de esforço (E-05):
   * ~30% da tração de projeto rural média — provisório, a confirmar.
   */
  tracaoReduzidaDaN: number;
  /** As trações foram confirmadas contra a norma? (só A35P por ora). */
  tracaoConfirmada: boolean;
  // ── Só cabos nus (DIS-NOR-012 Anexo VIII, Tabelas 42–47) ──
  /** Material: CAA (código S), CA (A) ou CAL (W). */
  material?: "CAA" | "CA" | "CAL";
  /** Bitola AWG/MCM (ex.: "4", "1/0", "336,4"). */
  bitola?: string;
  /** Codificação do condutor no desenho (Tab.42/43/44): ex. "S04", "A4/0", "W155". */
  codNorma?: string;
  /** "projeto" = pode ser proposto em obra nova; "existente" = só para representar o que há no campo. */
  uso?: "projeto" | "existente";
  /** Restrição/observação normativa. */
  nota?: string;
  /** Origem da tração urbana: Tab.14 da norma ou estimada. */
  tracaoFonte?: "tab14" | "estimada";
}

// ─── Postes ──────────────────────────────────────────────────────────────────

export type SecaoPoste = "circular" | "duploT";

// ─── Estruturas ──────────────────────────────────────────────────────────────

export type FuncaoEstrutura =
  | "tangente"
  | "angulo"
  | "encabecamento"
  | "fim"
  | "afastador";

export interface EstruturaDef {
  codigo: string;
  rotulo: string;
  funcao: FuncaoEstrutura;
  anguloMin?: number;
  anguloMax?: number;
  auto: boolean;
}

export interface SufixoDef {
  sufixo: string;
  rotulo: string;
  colado?: boolean;
}

// ─── PackConcessionaria ──────────────────────────────────────────────────────

export interface PackConcessionaria {
  id: string;
  nome: string;
  /** Tabelas de carga instalada / demanda / categorias do padrão de entrada (DIS-NOR-030 no caso da Elektro). */
  demanda?: TabelasDemanda;
  /** Unidade do DXF gerado. "m" = coordenadas UTM em metros (georreferenciado). */
  unidade: "m";

  // ── DXF ────────────────────────────────────────────────────────────────────
  camadas: {
    poste: CamadaDxf;
    posteGenerico: CamadaDxf;
    transformador: CamadaDxf;
    redePrimaria: CamadaDxf;
    linhaAuxiliar: CamadaDxf;
    numero: CamadaDxf;
    padraoEntrada: CamadaDxf;
  };
  /** Raio (m) dos símbolos no georreferenciado (visíveis ~1:1000). */
  raioPosteM: number;
  raioTrafoM: number;
  alturaTextoM: number;

  // ── Constantes normativas — rede compacta (DIS-NOR-013) ────────────────────
  normas: {
    /** Lance máximo sem amarração (m) — DIS-NOR-013 §6.17.3. */
    lanceMaxAmarracaoM: number;
    /** Espaçamento máximo do estribo de espera (m) — DIS-NOR-013 §6.15.2. */
    lanceEstribosM: number;
    /** Distância máxima transformador ↔ padrão de entrada do cliente (m). Regra do projetista (blueprint V1); confirmar a cláusula na norma. */
    distMaxTrafoPadraoM: number;
    /**
     * Códigos de estrutura que constituem ponto de amarração (encabeçamento /
     * ancoragem). Usado pelo motor de amarração para identificar fins de lance.
     */
    codigosAmarracao: readonly string[];
    /** Capacidade nominal padrão do poste (daN) — Quadro 8, colunar circular. */
    capacidadePadraoDaN: number;
    /** Comprimento do símbolo de estai no mapa (m). */
    estaiComprimentoM: number;
    /** Cabo padrão do piloto (rural MT). */
    caboPadrao: string;
    /** Condição de vento padrão do piloto (pior caso — mais exposto). */
    condicaoPadrao: CondicaoVento;
    /** Seção padrão do poste (rural MT). */
    postePadraoSecao: SecaoPoste;
    /** Altura padrão do poste (m) — mín. rural DIS-NOR-012 6.8.2. */
    postePadraoAlturaM: number;
  };

  // ── Constantes normativas — rede nua/rural (DIS-NOR-018 / DIS-NOR-012) ─────
  normasNua?: {
    /** Lance máximo sem amarração (m) — provisório, confirmar na DIS-NOR-018. */
    lanceMaxAmarracaoM: number;
    /** Espaçamento máximo do estribo de espera (m) — provisório (DIS-NOR-018). */
    lanceEstribosM: number;
    /**
     * Vão básico (m) usado no cálculo de tração reduzida.
     * Confirmado em DIS-NOR-012 Anexo X (exemplo usa VB = 40 m).
     */
    vanBasicoM: number;
    /**
     * Instalar para-raios a cada N km na rede rural.
     * DIS-NOR-012 §6.12.18i: a cada 3 km.
     */
    paraRaiosCadaKm: number;
    /**
     * Instalar chave seccionadora no início do alimentador rural
     * e a cada N km máximo no tronco.
     * DIS-NOR-012 §6.12.19: a cada 6 km.
     */
    seccionadorasCadaKm: number;
    /**
     * Vão máximo para RDC (rede compacta) em área rural.
     * Vãos > 100 m → rede nua permitida. DIS-NOR-012 §6.5.2 e §6.5.4c.
     */
    vaoMaxRdcRuralM: number;
    /**
     * Códigos de estrutura rede nua que constituem ponto de amarração.
     * N3 = fim de rede, N4 = ângulo/ancoragem, N3-N3 = duplo encabeçamento.
     */
    codigosAmarracao: readonly string[];
    /** Capacidade padrão do poste (daN) — rede nua (DIS-NOR-012 Quadro). */
    capacidadePadraoDaN: number;
    /** Cabo padrão da rede nua. */
    caboPadrao: string;
    /** Condição de vento padrão da rede nua (pior caso rural). */
    condicaoPadrao: CondicaoVento;
  };

  // ── Catálogo de cabos — rede compacta ──────────────────────────────────────
  cabos: CaboEntry[];

  // ── Catálogo de cabos — rede nua / rural (DIS-NOR-018) ────────────────────
  /**
   * Condutores nus ACSR e cobre para projetos de rede rural (DIS-NOR-018).
   * Ausente nos packs que não operam rede nua.
   * ⚠️ Trações PROVISÓRIAS — confirmar na DIS-NOR-012 §6.4+ (ainda não recebida).
   */
  cabosNus?: CaboEntry[];

  // ── Catálogo de postes ──────────────────────────────────────────────────────
  /**
   * Tabelas de alturas × cargas por seção (DIS-ETE-011 rev.06, Anexo I).
   * `circular[alturaM] = [carga1, carga2, …]`
   */
  postes: {
    circular: Record<number, number[]>;
    duploT: Record<number, number[]>;
  };

  // ── Catálogo de estruturas — rede compacta (DIS-NOR-013) ───────────────────
  estruturas: {
    /** Estruturas BASE (DIS-NOR-013). */
    catalogo: EstruturaDef[];
    /** Sufixos de equipamento (DIS-NOR-013 §6.16/6.21, Tabela 1). */
    sufixos: SufixoDef[];
  };

  // ── Catálogo de estruturas — rede nua/rural (DIS-NOR-018 Anexo I) ──────────
  /**
   * Estruturas padronizadas para rede com condutores nus até 36,2 kV.
   * Aplica-se a todos os distribuidores (Anexo I, Est. 1-24).
   * Para Neoenergia Elektro: N1/N3/N4/N3-N3/N4-N3 usam **meio beco**
   * (§6.10.3 e nota do Anexo I).
   */
  estruturasNua?: {
    catalogo: EstruturaDef[];
    sufixos: SufixoDef[];
  };
}

// ─── PACK_ELEKTRO ────────────────────────────────────────────────────────────

export const PACK_ELEKTRO: PackConcessionaria = {
  demanda: DEMANDA_ELEKTRO,
  id: "neoenergia-elektro-sp",
  nome: "Neoenergia Elektro (SP)",
  unidade: "m",

  // ── DXF ──────────────────────────────────────────────────────────────────
  camadas: {
    poste: { nome: "111-PONTO_SIGNIFICATIVO", cor: 50 },
    posteGenerico: { nome: "112-PONTO_SIGNIFICATIVO", cor: 50 },
    transformador: { nome: "115-UNIDADE_TRANSFORMADORA", cor: 80 },
    redePrimaria: { nome: "113-ALIMENTADOR_PRIMARIO", cor: 86 },
    linhaAuxiliar: { nome: "MKF-AUXILIAR", cor: 8 },
    numero: { nome: "3-PONTOS_SIGNIFICATIVO", cor: 10 },
    padraoEntrada: { nome: "MKF-PADRAO-ENTRADA", cor: 6 },
  },
  raioPosteM: 1.5,
  raioTrafoM: 3,
  alturaTextoM: 2.5,

  // ── Constantes normativas ───────────────────────────────────────────────
  normas: {
    lanceMaxAmarracaoM: 500,          // DIS-NOR-013 §6.17.3
    lanceEstribosM: 300,              // DIS-NOR-013 §6.15.2
    distMaxTrafoPadraoM: 30,          // trafo ≤ 30 m do padrão do cliente (blueprint V1) — confirmar cláusula
    codigosAmarracao: ["CE3", "CE4", "CE3-CE3", "CE3TR"],
    capacidadePadraoDaN: 400,         // Quadro 8, colunar circular, A35P
    estaiComprimentoM: 10,            // footprint aproximado no mapa
    caboPadrao: "A35P",
    condicaoPadrao: "rural_medio_baixo",
    postePadraoSecao: "circular",
    postePadraoAlturaM: 11,           // mín. rural DIS-NOR-012 6.8.2
  },

  // ── Constantes normativas — rede nua/rural ─────────────────────────────
  // Fonte: DIS-NOR-012 Rev.08 (critérios gerais) + DIS-NOR-018 Rev.01 (estruturas).
  normasNua: {
    lanceMaxAmarracaoM: 400,          // provisório — confirmar DIS-NOR-018
    lanceEstribosM: 300,              // provisório — confirmar DIS-NOR-018
    vanBasicoM: 40,                   // DIS-NOR-012 Anexo X (VB = 40 m)
    paraRaiosCadaKm: 3,               // DIS-NOR-012 §6.12.18i — rede rural
    seccionadorasCadaKm: 6,           // DIS-NOR-012 §6.12.19 — tronco rural
    vaoMaxRdcRuralM: 100,             // DIS-NOR-012 §6.5.2 + §6.5.4c
    codigosAmarracao: ["N3", "N4", "N3-N3", "N3-TT"],
    capacidadePadraoDaN: 400,         // provisório — confirmar DIS-NOR-018
    caboPadrao: "PENGUIN",
    condicaoPadrao: "rural_medio_baixo",
  },

  // ── Catálogo de cabos (DIS-NOR-013) ────────────────────────────────────
  // ⚠️ Só o A35P está confirmado (438/595/714 daN — validado contra a norma).
  // Os demais: físico (diâmetro/ruptura) da norma, tração provisória.
  cabos: [
    {
      codigo: "A35P",
      rotulo: "A35P — 35 mm² coberto 15 kV",
      secaoMm2: 35,
      tensaoKv: 15,
      diametroMm: 14.05,
      cordoalhaDiametroMm: 7.94,  // Neoenergia Elektro — DIS-NOR-013
      rupturaDaN: 455,
      tracaoDaN: { urbana: 438, rural_alto: 595, rural_medio_baixo: 714 },
      tracaoReduzidaDaN: 215, // ~30% de 714 (vão frouxo) — provisório
      tracaoConfirmada: true,
    },
    {
      codigo: "A70P",
      rotulo: "A70P — 70 mm² coberto 15 kV (provisório)",
      secaoMm2: 70,
      tensaoKv: 15,
      diametroMm: 16.75,
      rupturaDaN: 910,
      tracaoDaN: { urbana: 511, rural_alto: 668, rural_medio_baixo: 793 },
      tracaoReduzidaDaN: 240,
      tracaoConfirmada: false,
    },
    {
      codigo: "A185P",
      rotulo: "A185P — 185 mm² coberto 15 kV (provisório)",
      secaoMm2: 185,
      tensaoKv: 15,
      diametroMm: 23.05,
      rupturaDaN: 2405,
      tracaoDaN: { urbana: 714, rural_alto: 871, rural_medio_baixo: 990 },
      tracaoReduzidaDaN: 300,
      tracaoConfirmada: false,
    },
  ],

  // ── Catálogo de cabos nus CAA — rede rural (DIS-NOR-012 + DIS-NOR-018) ────
  //
  // Dados físicos: DIS-NOR-012 Rev.08 Tabela 20 (designação AWG/MCM — padrão Elektro).
  //   ⚠️ Os cabos nus da Neoenergia Elektro usam designação AWG (#4, #1/0, #4/0, 336.4MCM),
  //   NÃO a designação métrica IEC (16, 25, 35, 95 mm²) — são cabos maiores!
  //
  // Trações:
  //   • Coluna "urbana": DIS-NOR-012 Tabela 14, vão básico VB = 40 m (§6.13 + Anexo X).
  //     Confirmadas: Anexo X usa explicitamente 347 daN/fase para 4/0 CAA no exemplo TR.
  //   • Colunas "rural_alto" e "rural_medio_baixo": estimadas pela mesma proporção
  //     da rede compacta (A35P urbana/rural ≈ 1,36/1,63×). ⚠️ CONFIRMAR na DIS-NOR-018.
  //
  // tração reduzida TR = (VR / VB)² × TB  (DIS-NOR-012 §6.13.10.2).
  //
  // Cabos de cobre excluídos: DIS-NOR-012 Tabela 23 nota — uso restrito a aterramento,
  // expressamente proibidos em redes primárias.
  cabosNus: [
    {
      // 4 AWG CAA (Swan) — DIS-NOR-012 Tab.20; tração Tab.14 (40 m)
      codigo: "SWAN",
      rotulo: "SWAN — 4 AWG CAA · S04",
      material: "CAA",
      bitola: "4",
      codNorma: "S04",
      uso: "projeto",
      secaoMm2: 24.71,
      tensaoKv: 15,
      diametroMm: 6.36,
      rupturaDaN: 839,
      tracaoDaN: { urbana: 75, rural_alto: 102, rural_medio_baixo: 122 },
      tracaoReduzidaDaN: 37,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 2 AWG CAA (Sparrow) — DIS-NOR-012 Tab.20; tração ESTIMADA (Tab.14 não traz) pela razão tração/ruptura da família
      codigo: "SPARROW",
      rotulo: "SPARROW — 2 AWG CAA · S02",
      material: "CAA",
      bitola: "2",
      codNorma: "S02",
      uso: "existente",
      nota: "Só manutenção (DIS-NOR-012 Tab.20, nota 2) — não usar em obra nova.",
      secaoMm2: 39.19,
      tensaoKv: 15,
      diametroMm: 8.01,
      rupturaDaN: 1268,
      tracaoDaN: { urbana: 113, rural_alto: 154, rural_medio_baixo: 184 },
      tracaoReduzidaDaN: 46,
      tracaoFonte: "estimada",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 1/0 AWG CAA (Raven) — DIS-NOR-012 Tab.20; tração Tab.14 (40 m)
      codigo: "RAVEN",
      rotulo: "RAVEN — 1/0 AWG CAA · S1/0",
      material: "CAA",
      bitola: "1/0",
      codNorma: "S1/0",
      uso: "projeto",
      secaoMm2: 62.44,
      tensaoKv: 15,
      diametroMm: 10.11,
      rupturaDaN: 1935,
      tracaoDaN: { urbana: 173, rural_alto: 235, rural_medio_baixo: 282 },
      tracaoReduzidaDaN: 85,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 2/0 AWG CAA (Quail) — DIS-NOR-012 Tab.20; tração ESTIMADA (Tab.14 não traz) pela razão tração/ruptura da família
      codigo: "QUAIL",
      rotulo: "QUAIL — 2/0 AWG CAA · S2/0",
      material: "CAA",
      bitola: "2/0",
      codNorma: "S2/0",
      uso: "existente",
      nota: "Só manutenção (DIS-NOR-012 Tab.20, nota 2) — não usar em obra nova.",
      secaoMm2: 78.55,
      tensaoKv: 15,
      diametroMm: 11.34,
      rupturaDaN: 2359,
      tracaoDaN: { urbana: 210, rural_alto: 286, rural_medio_baixo: 342 },
      tracaoReduzidaDaN: 86,
      tracaoFonte: "estimada",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 4/0 AWG CAA (Penguin) — DIS-NOR-012 Tab.20; tração Tab.14 (40 m)
      codigo: "PENGUIN",
      rotulo: "PENGUIN — 4/0 AWG CAA · S4/0",
      material: "CAA",
      bitola: "4/0",
      codNorma: "S4/0",
      uso: "projeto",
      secaoMm2: 125.1,
      tensaoKv: 15,
      diametroMm: 14.31,
      rupturaDaN: 2941,
      tracaoDaN: { urbana: 347, rural_alto: 472, rural_medio_baixo: 566 },
      tracaoReduzidaDaN: 142,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 336,4 MCM CAA (Linnet) — DIS-NOR-012 Tab.20; tração Tab.14 (40 m)
      codigo: "LINNET",
      rotulo: "LINNET — 336,4 MCM CAA · S336,4",
      material: "CAA",
      bitola: "336,4",
      codNorma: "S336,4",
      uso: "projeto",
      secaoMm2: 198.4,
      tensaoKv: 15,
      diametroMm: 18.31,
      rupturaDaN: 6273,
      tracaoDaN: { urbana: 551, rural_alto: 749, rural_medio_baixo: 898 },
      tracaoReduzidaDaN: 225,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 477 MCM CAA (Hawk) — DIS-NOR-012 Tab.20; tração ESTIMADA (Tab.14 não traz) pela razão tração/ruptura da família
      codigo: "HAWK",
      rotulo: "HAWK — 477 MCM CAA · S477",
      material: "CAA",
      bitola: "477",
      codNorma: "S477",
      uso: "projeto",
      nota: "Tab.14 não traz a tração do 477 — valor estimado.",
      secaoMm2: 281.1,
      tensaoKv: 15,
      diametroMm: 21.8,
      rupturaDaN: 8673,
      tracaoDaN: { urbana: 772, rural_alto: 1050, rural_medio_baixo: 1258 },
      tracaoReduzidaDaN: 314,
      tracaoFonte: "estimada",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 2 AWG CA (Iris) — DIS-NOR-012 Tab.21; tração Tab.14 (40 m)
      codigo: "IRIS",
      rotulo: "IRIS — 2 AWG CA · A02",
      material: "CA",
      bitola: "2",
      codNorma: "A02",
      uso: "existente",
      nota: "CA: exclusivo de rede secundária, vedado em rede primária nova (Tab.21, nota 3). Serve para representar rede existente.",
      secaoMm2: 33.54,
      tensaoKv: 15,
      diametroMm: 7.41,
      rupturaDaN: 595,
      tracaoDaN: { urbana: 86, rural_alto: 117, rural_medio_baixo: 140 },
      tracaoReduzidaDaN: 35,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 2/0 AWG CA (Aster) — DIS-NOR-012 Tab.21; tração Tab.14 (40 m)
      codigo: "ASTER",
      rotulo: "ASTER — 2/0 AWG CA · A2/0",
      material: "CA",
      bitola: "2/0",
      codNorma: "A2/0",
      uso: "existente",
      nota: "CA: exclusivo de rede secundária, vedado em rede primária nova (Tab.21, nota 3). Serve para representar rede existente.",
      secaoMm2: 67.35,
      tensaoKv: 15,
      diametroMm: 10.5,
      rupturaDaN: 1099,
      tracaoDaN: { urbana: 173, rural_alto: 235, rural_medio_baixo: 282 },
      tracaoReduzidaDaN: 70,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 4/0 AWG CA (Oxlip) — DIS-NOR-012 Tab.21; tração Tab.14 (40 m)
      codigo: "OXLIP",
      rotulo: "OXLIP — 4/0 AWG CA · A4/0",
      material: "CA",
      bitola: "4/0",
      codNorma: "A4/0",
      uso: "existente",
      nota: "CA: exclusivo de rede secundária, vedado em rede primária nova (Tab.21, nota 3). Serve para representar rede existente.",
      secaoMm2: 107.41,
      tensaoKv: 15,
      diametroMm: 13.26,
      rupturaDaN: 1692,
      tracaoDaN: { urbana: 274, rural_alto: 373, rural_medio_baixo: 447 },
      tracaoReduzidaDaN: 112,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 336,4 MCM CA (Tulip) — DIS-NOR-012 Tab.21; tração Tab.14 (40 m)
      codigo: "TULIP",
      rotulo: "TULIP — 336,4 MCM CA · A336,4",
      material: "CA",
      bitola: "336,4",
      codNorma: "A336,4",
      uso: "existente",
      nota: "CA: exclusivo de rede secundária, vedado em rede primária nova (Tab.21, nota 3). Serve para representar rede existente.",
      secaoMm2: 170.48,
      tensaoKv: 15,
      diametroMm: 16.9,
      rupturaDaN: 2697,
      tracaoDaN: { urbana: 436, rural_alto: 593, rural_medio_baixo: 711 },
      tracaoReduzidaDaN: 178,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 477 MCM CA (Cosmos) — DIS-NOR-012 Tab.21; tração ESTIMADA (Tab.14 não traz) pela razão tração/ruptura da família
      codigo: "COSMOS",
      rotulo: "COSMOS — 477 MCM CA · A477",
      material: "CA",
      bitola: "477",
      codNorma: "A477",
      uso: "existente",
      nota: "CA: exclusivo de rede secundária, vedado em rede primária nova (Tab.21, nota 3). Tab.14 não traz a tração do 477 — valor estimado.",
      secaoMm2: 241.15,
      tensaoKv: 15,
      diametroMm: 20.1,
      rupturaDaN: 3701,
      tracaoDaN: { urbana: 592, rural_alto: 805, rural_medio_baixo: 965 },
      tracaoReduzidaDaN: 241,
      tracaoFonte: "estimada",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 77,47 MCM CAL (Ames) — DIS-NOR-012 Tab.22; tração Tab.14 (40 m)
      codigo: "AMES",
      rotulo: "AMES — 77,47 MCM CAL · W077",
      material: "CAL",
      bitola: "77,47",
      codNorma: "W077",
      uso: "projeto",
      nota: "Alumínio liga — zona de agressividade salina (item 6.5.6).",
      secaoMm2: 39.19,
      tensaoKv: 15,
      diametroMm: 8.01,
      rupturaDaN: 1245,
      tracaoDaN: { urbana: 72, rural_alto: 98, rural_medio_baixo: 117 },
      tracaoReduzidaDaN: 29,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 155,4 MCM CAL (Anaheim) — DIS-NOR-012 Tab.22; tração Tab.14 (40 m)
      codigo: "ANAHEIM",
      rotulo: "ANAHEIM — 155,4 MCM CAL · W155",
      material: "CAL",
      bitola: "155,4",
      codNorma: "W155",
      uso: "projeto",
      nota: "Alumínio liga — zona de agressividade salina (item 6.5.6).",
      secaoMm2: 78.55,
      tensaoKv: 15,
      diametroMm: 11.34,
      rupturaDaN: 2391,
      tracaoDaN: { urbana: 144, rural_alto: 196, rural_medio_baixo: 235 },
      tracaoReduzidaDaN: 59,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 246,9 MCM CAL (Alliance) — DIS-NOR-012 Tab.22; tração Tab.14 (40 m)
      codigo: "ALLIANCE",
      rotulo: "ALLIANCE — 246,9 MCM CAL · W246",
      material: "CAL",
      bitola: "246,9",
      codNorma: "W246",
      uso: "projeto",
      nota: "Alumínio liga — zona de agressividade salina (item 6.5.6).",
      secaoMm2: 125.09,
      tensaoKv: 15,
      diametroMm: 14.31,
      rupturaDaN: 3807,
      tracaoDaN: { urbana: 227, rural_alto: 309, rural_medio_baixo: 370 },
      tracaoReduzidaDaN: 92,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
    {
      // 465,4 MCM CAL (Cairo) — DIS-NOR-012 Tab.22; tração Tab.14 (40 m)
      codigo: "CAIRO",
      rotulo: "CAIRO — 465,4 MCM CAL · W465",
      material: "CAL",
      bitola: "465,4",
      codNorma: "W465",
      uso: "projeto",
      nota: "Alumínio liga — zona de agressividade salina (item 6.5.6).",
      secaoMm2: 235.82,
      tensaoKv: 15,
      diametroMm: 19.9,
      rupturaDaN: 6969,
      tracaoDaN: { urbana: 427, rural_alto: 581, rural_medio_baixo: 696 },
      tracaoReduzidaDaN: 174,
      tracaoFonte: "tab14",
      tracaoConfirmada: false,        // rural: estimada (aguarda DIS-NOR-018)
    },
  ],

  // ── Catálogo de postes (DIS-ETE-011 rev.06, Anexo I) ───────────────────
  postes: {
    circular: {
      9:  [400, 600, 1000, 1500],
      11: [400, 600, 1000, 1500],
      12: [400, 600, 1000, 1500, 2000],
      14: [1000, 1500, 2000],
      16: [1000, 1500],
    },
    duploT: {
      9:  [200, 300],
      11: [200, 300],
      12: [200, 300],
      14: [300],
      16: [300],
    },
  },

  // ── Catálogo de estruturas (DIS-NOR-013) ───────────────────────────────
  estruturas: {
    catalogo: [
      { codigo: "CE1",     rotulo: "CE1 — tangente (0–6°)",                    funcao: "tangente",     anguloMin: 0,  anguloMax: 6,  auto: true  },
      { codigo: "CE1A",    rotulo: "CE1A — tangente antibalanço",               funcao: "tangente",     anguloMin: 0,  anguloMax: 6,  auto: false },
      { codigo: "CE2",     rotulo: "CE2 — ângulo (6–60°)",                      funcao: "angulo",       anguloMin: 6,  anguloMax: 60, auto: true  },
      { codigo: "CE4",     rotulo: "CE4 — ancoragem / ângulo (60–90°)",         funcao: "angulo",       anguloMin: 60, anguloMax: 90, auto: true  },
      { codigo: "CE3-CE3", rotulo: "CE3-CE3 — duplo encabeçamento (> 90°)",    funcao: "encabecamento",anguloMin: 90,                auto: true  },
      { codigo: "CE3",     rotulo: "CE3 — encabeçamento / fim de rede",         funcao: "fim",                                        auto: true  },
      { codigo: "CE3TR",   rotulo: "CE3TR — fim de rede com transformador",     funcao: "fim",                                        auto: true  },
      { codigo: "CE2TR",   rotulo: "CE2TR — transformador sob a rede (≤ 60°)", funcao: "angulo",       anguloMin: 0,  anguloMax: 60, auto: true  },
      { codigo: "CE4TR",   rotulo: "CE4TR — transformador em ângulo (60–90°)", funcao: "angulo",       anguloMin: 60, anguloMax: 90, auto: true  },
      { codigo: "CE2.3",   rotulo: "CE2.3 — derivação mesmo nível/lado",       funcao: "fim",                                        auto: false },
      { codigo: "CE2.CE3", rotulo: "CE2.CE3 — derivação mesmo nível/lados op.",funcao: "fim",                                        auto: false },
      { codigo: "CE2-CE3", rotulo: "CE2-CE3 — derivação níveis diferentes",    funcao: "fim",                                        auto: false },
      { codigo: "CEJ1",    rotulo: "CEJ1 — tangente com afastador",            funcao: "afastador",    anguloMin: 0,  anguloMax: 6,  auto: false },
      { codigo: "CEJ1-SAH",rotulo: "CEJ1 SAH — afastador 2500 mm",            funcao: "afastador",    anguloMin: 0,  anguloMax: 6,  auto: false },
      { codigo: "CEJ2",    rotulo: "CEJ2 — ângulo com afastador",              funcao: "afastador",    anguloMin: 6,  anguloMax: 60, auto: false },
      { codigo: "CEJ2-SAH",rotulo: "CEJ2 SAH — afastador 2500 mm",            funcao: "afastador",    anguloMin: 6,  anguloMax: 60, auto: false },
    ],
    sufixos: [
      { sufixo: "TR",   rotulo: "Transformador",                 colado: true },
      { sufixo: "TRSC", rotulo: "Transformador sem chave fusível",colado: true },
      { sufixo: "CF",   rotulo: "Chave fusível"                              },
      { sufixo: "PR",   rotulo: "Para-raios"                                 },
      { sufixo: "SU",   rotulo: "Seccionador unipolar"                       },
      { sufixo: "SUH",  rotulo: "Seccionador unipolar horizontal"            },
      { sufixo: "SUI",  rotulo: "Seccionador unipolar inclinado"             },
      { sufixo: "DS",   rotulo: "Derivação subterrânea (descida)"            },
      { sufixo: "SAH",  rotulo: "Suporte afastador horizontal"               },
      { sufixo: "PU",   rotulo: "Poste existente (elevação)"                 },
    ],
  },

  // ── Catálogo de estruturas — rede nua/rural (DIS-NOR-018 Anexo I) ──────
  // Estruturas padronizadas 1-24 (Anexo I) = todos os distribuidores.
  // Para Neoenergia Elektro: N1/N3/N4/N3-N3/N4-N3 usam MEIO BECO
  // (§6.10.3 e nota específica do Anexo I da DIS-NOR-018 Rev.01).
  //
  // Mapeamento compacta → nua:
  //   CE1      → N1        (tangente 0–6°)
  //   CE2/CE4  → N4        (ângulo 6–60°)
  //   CE3-CE3  → N3-N3     (duplo encabeçamento > 60°)
  //   CE3      → N3        (fim de rede)
  //   CE2TR/CE4TR → N1-TT  (trafo passante)
  //   CE3TR    → N3-TT     (trafo fim de rede)
  //   CE2.3    → N4-N3     (derivação sem CF)
  estruturasNua: {
    catalogo: [
      // Estruturas automáticas (classificação por ângulo de deflexão)
      { codigo: "N1",     rotulo: "N1 — tangente (0–6°) [meio beco]",              funcao: "tangente",      anguloMin: 0,  anguloMax: 6,  auto: true  },
      { codigo: "N4",     rotulo: "N4 — amarração / ângulo (6–60°) [meio beco]",   funcao: "angulo",        anguloMin: 6,  anguloMax: 60, auto: true  },
      { codigo: "N3-N3",  rotulo: "N3-N3 — duplo encabeçamento (> 60°) [meio beco]",funcao:"encabecamento", anguloMin: 60,               auto: true  },
      { codigo: "N3",     rotulo: "N3 — encabeçamento / fim de rede [meio beco]",  funcao: "fim",                                         auto: true  },
      // Transformadores (automáticos por grau do nó)
      { codigo: "N1-TT",  rotulo: "N1-TT — trafo passante (sob a rede)",           funcao: "tangente",      anguloMin: 0,  anguloMax: 6,  auto: true  },
      { codigo: "N3-TT",  rotulo: "N3-TT — trafo fim de rede",                    funcao: "fim",                                         auto: true  },
      // Estruturas manuais
      { codigo: "N4-N3",  rotulo: "N4-N3 — derivação sem chave fusível [meio beco]",funcao:"fim",                                        auto: false },
      { codigo: "N4-CFU", rotulo: "N4-CFU — chave fusível em alinhamento",         funcao: "angulo",        anguloMin: 0,  anguloMax: 60, auto: false },
      { codigo: "N3-TT-SOB", rotulo: "N3-TT-SOB — trafo fim de rede com CF sob rede",funcao:"fim",                                      auto: false },
      // Estruturas de baixa tensão (rede secundária) — DIS-NOR-018 §7
      { codigo: "B1",     rotulo: "B1 — tangente BT (0–6°) [meio beco]",           funcao: "tangente",      anguloMin: 0,  anguloMax: 6,  auto: false },
      { codigo: "B3",     rotulo: "B3 — encabeçamento BT [meio beco]",             funcao: "fim",                                         auto: false },
      { codigo: "B4",     rotulo: "B4 — ângulo BT (6–60°) [meio beco]",            funcao: "angulo",        anguloMin: 6,  anguloMax: 60, auto: false },
    ],
    sufixos: [
      // Sufixos comuns rede nua (DIS-NOR-018)
      { sufixo: "TT",   rotulo: "Transformador (rede nua)",      colado: true },
      { sufixo: "SOB",  rotulo: "Sob a rede (CF abaixo dos condutores)" },
      { sufixo: "CFU",  rotulo: "Chave fusível"                          },
      { sufixo: "PR",   rotulo: "Para-raios"                             },
      { sufixo: "SU",   rotulo: "Seccionador unipolar"                   },
      { sufixo: "DS",   rotulo: "Derivação subterrânea (descida)"        },
    ],
  },
};

// ─── Helpers DXF ─────────────────────────────────────────────────────────────

/** Camada DXF de um ponto conforme seu tipo. */
export function camadaDoPonto(pack: PackConcessionaria, tipo: TipoPonto): CamadaDxf {
  if (ehTipoTrafo(tipo)) return pack.camadas.transformador;
  if (tipo === "padraoEntrada") return pack.camadas.padraoEntrada;
  if (tipo === "generico") return pack.camadas.posteGenerico;
  return pack.camadas.poste; // postePropostoo e outros
}
