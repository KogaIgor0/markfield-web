import type { TipoPonto } from "./model";

/**
 * Simbologia do pacote Neoenergia/Elektro — DIS-NOR-012 rev.08, Anexo VIII
 * (pág. 82–89). Descrita em PRIMITIVAS GEOMÉTRICAS neutras, em um sistema de
 * coordenadas com **Y para cima** e tamanho unitário (raio do poste = 1), para
 * que o DXF (blocos) e a prancha na tela (SVG) desenhem exatamente o mesmo.
 *
 * Regra da norma: o símbolo **existente** é só contorno; o **a instalar** é o
 * mesmo símbolo com a **metade direita preenchida**.
 */
export type Pt = [number, number];
export type Prim =
  | { k: "c"; r: number; cx?: number; cy?: number } // círculo (contorno)
  | { k: "l"; a: Pt; b: Pt } // segmento
  | { k: "p"; pts: Pt[]; fechada: boolean } // polilinha
  | { k: "f"; pts: Pt[] }; // polígono CONVEXO preenchido

export type NomeSimbolo =
  | "POSTE_CIRC_EXIST"
  | "POSTE_CIRC_INSTALAR"
  | "POSTE_MAD_EXIST"
  | "POSTE_MAD_INSTALAR"
  | "POSTE_DT_EXIST"
  | "POSTE_DT_INSTALAR"
  | "TRAFO_EXIST"
  | "TRAFO_INSTALAR"
  | "CHAVE_FUSIVEL_EXIST"
  | "CHAVE_FUSIVEL_INSTALAR"
  | "PARARAIOS_EXIST"
  | "PARARAIOS_INSTALAR"
  | "ATERRAMENTO_EXIST"
  | "ATERRAMENTO_INSTALAR";

/** Metade direita de um disco (polígono convexo), para o preenchimento "a instalar". */
function meioDisco(r: number, n = 18): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / n;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return pts;
}

const PERFIL_I: Pt[] = [
  [-1, -1], [1, -1], [1, -0.65], [0.3, -0.65], [0.3, 0.65], [1, 0.65],
  [1, 1], [-1, 1], [-1, 0.65], [-0.3, 0.65], [-0.3, -0.65], [-1, -0.65],
];

/** Meio disco (convexo) com centro `c`, raio `r`, abaulado na direção `dirDeg`. */
function meioDiscoEm(c: Pt, r: number, dirDeg: number, n = 14): Pt[] {
  const pts: Pt[] = [];
  const a0 = ((dirDeg - 90) * Math.PI) / 180;
  for (let i = 0; i <= n; i++) {
    const a = a0 + (Math.PI * i) / n;
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return pts;
}

function discoCheio(c: Pt, r: number, n = 12): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return pts;
}

/** Arco "(" aberto para a direita, centro `c`, raio `r`. */
function arcoParenteses(c: Pt, r: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = ((110 + (140 * i) / 8) * Math.PI) / 180;
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return pts;
}

/**
 * Chave-fusível, abertura com carga (norma pág. 83): "S" feito de dois meio-discos
 * pretos em lados opostos de uma lâmina inclinada; à direita um pequeno ")-".
 */
const TETA = 27;
const chaveGlifo: Prim[] = (() => {
  const d: Pt = [Math.cos((TETA * Math.PI) / 180), Math.sin((TETA * Math.PI) / 180)];
  const L = 0.95;
  const p0: Pt = [-L * d[0], -L * d[1]];
  const p1: Pt = [L * d[0], L * d[1]];
  const c1: Pt = [p0[0] / 2, p0[1] / 2];
  const c2: Pt = [p1[0] / 2, p1[1] / 2];
  const r = L / 2;
  return [
    { k: "f", pts: meioDiscoEm(c1, r, TETA - 90) },
    { k: "f", pts: meioDiscoEm(c2, r, TETA + 90) },
    { k: "l", a: p0, b: p1 },
  ];
})();
const chaveParen: Prim[] = [
  { k: "p", pts: arcoParenteses([1.55, -0.45], 0.45), fechada: false },
  { k: "l", a: [1.55, -0.45], b: [2.5, -0.45] },
];

/** Barras de terra decrescentes (símbolo de aterramento / pé do para-raios). */
function barrasTerra(x0: number): Prim[] {
  const alt = [0.9, 0.65, 0.4, 0.2];
  return alt.map((h, i) => ({ k: "l", a: [x0 + i * 0.32, -h], b: [x0 + i * 0.32, h] }) as Prim);
}
const aterrGlifo: Prim[] = barrasTerra(-0.5);
const praioGlifo: Prim[] = [
  { k: "f", pts: discoCheio([-1.0, 0], 0.22) },
  { k: "f", pts: discoCheio([-0.5, 0], 0.22) },
  ...barrasTerra(0.0),
];

const circExist: Prim[] = [
  { k: "c", r: 1 },
  { k: "c", r: 0.68 },
];
const madExist: Prim[] = [{ k: "c", r: 1 }];
const dtExist: Prim[] = [{ k: "p", pts: PERFIL_I, fechada: true }];
const triExist: Prim[] = [
  { k: "p", pts: [[-1.1, 1.2], [1.1, 1.2], [0, -1]], fechada: true },
  { k: "l", a: [0, -1], b: [0, -2] },
];
export const SIMBOLOS: Record<NomeSimbolo, Prim[]> = {
  POSTE_CIRC_EXIST: circExist,
  POSTE_CIRC_INSTALAR: [...circExist, { k: "f", pts: meioDisco(0.98) }],
  POSTE_MAD_EXIST: madExist,
  POSTE_MAD_INSTALAR: [...madExist, { k: "f", pts: meioDisco(0.98) }],
  POSTE_DT_EXIST: dtExist,
  POSTE_DT_INSTALAR: [
    ...dtExist,
    { k: "f", pts: [[0, -1], [1, -1], [1, -0.65], [0, -0.65]] },
    { k: "f", pts: [[0, -0.65], [0.3, -0.65], [0.3, 0.65], [0, 0.65]] },
    { k: "f", pts: [[0, 0.65], [1, 0.65], [1, 1], [0, 1]] },
  ],
  TRAFO_EXIST: triExist,
  TRAFO_INSTALAR: [...triExist, { k: "f", pts: [[0, 1.2], [1.1, 1.2], [0, -1]] }],
  CHAVE_FUSIVEL_EXIST: [...chaveGlifo, ...chaveParen],
  CHAVE_FUSIVEL_INSTALAR: [{ k: "c", r: 1.6, cx: 0.2 }, ...chaveGlifo, { k: "p", pts: arcoParenteses([1.15, -0.4], 0.4), fechada: false }],
  ATERRAMENTO_EXIST: aterrGlifo,
  ATERRAMENTO_INSTALAR: [{ k: "c", r: 1.4, cx: 0.1 }, ...aterrGlifo],
  PARARAIOS_EXIST: praioGlifo,
  PARARAIOS_INSTALAR: [{ k: "c", r: 1.55, cx: -0.1 }, ...praioGlifo],
};

/** Qual símbolo da norma representa cada tipo de ponto (undefined = sem símbolo próprio). */
export function simboloDoTipo(tipo: TipoPonto): NomeSimbolo | undefined {
  switch (tipo) {
    case "postePropostoo": return "POSTE_CIRC_INSTALAR";
    case "posteCircularExistente": return "POSTE_CIRC_EXIST";
    case "posteMadeira": return "POSTE_MAD_EXIST";
    case "posteDuploTProposto": return "POSTE_DT_INSTALAR";
    case "posteDuploTExistente": return "POSTE_DT_EXIST";
    case "transformador": return "TRAFO_INSTALAR";
    case "transformadorExistente": return "TRAFO_EXIST";
    case "chaveFusivelProposta": return "CHAVE_FUSIVEL_INSTALAR";
    case "chaveFusivelExistente": return "CHAVE_FUSIVEL_EXIST";
    default: return undefined;
  }
}

/** Código do poste no padrão da norma (pág. 88): altura(m)+carga(daN), `D` p/ duplo T. Ex.: 11400, 9300D. */
export function codigoPosteNorma(alturaM: number, cargaDaN: number, duploT: boolean): string {
  return `${alturaM}${cargaDaN}${duploT ? "D" : ""}`;
}
