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
 * Equipamentos de linha (norma pág. 82/83), medidos sobre a figura da norma.
 * Convenção: origem (0,0) = PONTO DE LIGAÇÃO (fim do traço de entrada); o traço entra
 * pela esquerda (−x) e o símbolo fica à direita. Para ligar a um poste, gira-se o
 * símbolo para que +x aponte para fora do poste. Unidade: círculo "a instalar" = 1,5.
 */
export const L_TRACO = 1.2; // traço de entrada curto; a linha até o poste é desenhada na prancha
const traco = (): Prim => ({ k: "l", a: [-L_TRACO, 0], b: [0, 0] });

/** Chave-fusível, abertura com carga: "S" de dois meio-discos pretos + lâmina inclinada. */
const chaveGlifo: Prim[] = (() => {
  const U = 1.5;
  const P0: Pt = [0, 0];
  const M: Pt = [1.2, 0.69];
  const M2: Pt = [1.17, 0.69];
  const P1: Pt = [2.325, 1.305];
  const c1: Pt = [(P0[0] + M[0]) / 2, (P0[1] + M[1]) / 2];
  const c2: Pt = [(M2[0] + P1[0]) / 2, (M2[1] + P1[1]) / 2];
  const r1 = Math.hypot(M[0] - P0[0], M[1] - P0[1]) / 2;
  const r2 = Math.hypot(P1[0] - M2[0], P1[1] - M2[1]) / 2;
  void U;
  return [
    { k: "f", pts: meioDiscoEm(c1, r1, -60) },
    { k: "f", pts: meioDiscoEm(c2, r2, 118) },
    { k: "l", a: P0, b: P1 },
  ];
})();
const chaveParen = (cx: number): Prim[] => [
  { k: "p", pts: arcoParenteses([cx, 0.015], 0.405), fechada: false },
  { k: "l", a: [cx - 0.405, 0.015], b: [cx + 0.1, 0.015] },
];

/** Barras de terra decrescentes: 1ª barra em x=0 (ponto de ligação), recuo 0,3. */
function barrasTerra(x0: number): Prim[] {
  const alt = [0.93, 0.69, 0.465, 0.23];
  return alt.map((h, i) => ({ k: "l", a: [x0 + i * 0.3, -h], b: [x0 + i * 0.3, h] }) as Prim);
}
const aterrGlifo: Prim[] = barrasTerra(0);
const praioGlifoInst: Prim[] = [
  { k: "f", pts: discoCheio([-1.575, 0], 0.345) },
  { k: "f", pts: discoCheio([-0.66, 0], 0.345) },
  ...barrasTerra(0),
];
const praioGlifoExist: Prim[] = [
  { k: "f", pts: discoCheio([-2.175, 0], 0.345) },
  { k: "f", pts: discoCheio([-1.08, 0], 0.345) },
  ...barrasTerra(0),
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
  CHAVE_FUSIVEL_EXIST: [traco(), ...chaveGlifo, ...chaveParen(4.05)],
  CHAVE_FUSIVEL_INSTALAR: [traco(), { k: "c", r: 1.5, cx: 1.35, cy: 0.615 }, ...chaveGlifo, ...chaveParen(2.655)],
  ATERRAMENTO_EXIST: [traco(), ...aterrGlifo],
  ATERRAMENTO_INSTALAR: [{ k: "c", r: 1.5, cx: -0.105 }, { k: "l", a: [-1.605, 0], b: [0, 0] }, ...aterrGlifo], // haste: da borda do círculo até a 1ª barra (emenda com a linha de fora)
  PARARAIOS_EXIST: [traco(), ...praioGlifoExist],
  PARARAIOS_INSTALAR: [{ k: "c", r: 1.5, cx: -0.39 }, { k: "l", a: [-1.89, 0], b: [0, 0] }, ...praioGlifoInst],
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
