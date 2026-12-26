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
  | "CHAVE_FUSIVEL_INSTALAR";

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

function sCurva(): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= 16; i++) {
    const x = -1 + (2 * i) / 16;
    pts.push([x, -0.55 * Math.sin(Math.PI * x)]);
  }
  return pts;
}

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
const chaveExist: Prim[] = [
  { k: "p", pts: sCurva(), fechada: false },
  { k: "l", a: [1, 0], b: [1.7, -0.5] },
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
  CHAVE_FUSIVEL_EXIST: chaveExist,
  CHAVE_FUSIVEL_INSTALAR: [{ k: "c", r: 1.5 }, { k: "p", pts: sCurva(), fechada: false }],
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
