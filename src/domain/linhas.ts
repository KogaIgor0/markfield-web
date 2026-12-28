import type { DadosCerca, EstiloLinha, LatLng, LinhaLivre, MarcaCerca, Projeto } from "./model";
import { novoId } from "./ids";
import { distanciaM } from "./vaos";

/**
 * Linhas livres (ferramenta "Linha"): traçados auxiliares que NÃO são rede — cerca, caminho,
 * córrego, divisa. Para projeto de rede elétrica a cerca importa (aterramento / seccionamento).
 * Mesma entidade `linhasLivres[]` do contrato `.mkf`: vale para a linha do app e a desenhada no web.
 */

export interface EstiloLinhaInfo {
  id: EstiloLinha;
  nome: string;
  /** Cor no mapa do editor. */
  cor: string;
  /** Camada no DXF da prancha. */
  camadaDxf: string;
}

/** Estilos oferecidos ao desenhar (o app só conhece cerca/contínua/ponto-traço; `outro` é do web). */
export const ESTILOS_LINHA: readonly EstiloLinhaInfo[] = [
  { id: "cerca", nome: "Cerca", cor: "#f44336", camadaDxf: "MF_CERCA" },
  { id: "continua", nome: "Caminho / estrada", cor: "#4caf50", camadaDxf: "MF_CAMINHO" },
  { id: "pontoTraco", nome: "Córrego / curso d'água", cor: "#2196f3", camadaDxf: "MF_CORREGO" },
  { id: "outro", nome: "Outra (divisa, apoio)", cor: "#9aa5b1", camadaDxf: "MF_LINHA_AUX" },
];

export function infoEstiloLinha(e: EstiloLinha | undefined): EstiloLinhaInfo {
  return ESTILOS_LINHA.find((x) => x.id === e) ?? ESTILOS_LINHA[1];
}

const tocar = (p: Projeto): Projeto => ({ ...p, meta: { ...p.meta, atualizadoEm: new Date().toISOString() } });

/** Comprimento total da polilinha, em metros. */
export function comprimentoLinhaM(caminho: LatLng[]): number {
  let t = 0;
  for (let i = 0; i + 1 < caminho.length; i++) t += distanciaM(caminho[i], caminho[i + 1]);
  return t;
}

/** Remove vértices repetidos em sequência (clique duplo gera dois cliques no mesmo ponto). */
export function limparCaminho(caminho: LatLng[], tolM = 0.5): LatLng[] {
  const saida: LatLng[] = [];
  for (const c of caminho) {
    const ult = saida[saida.length - 1];
    if (!ult || distanciaM(ult, c) > tolM) saida.push(c);
  }
  return saida;
}

/** Cria a linha (≥ 2 vértices distintos). Devolve `null` quando o caminho não serve. */
export function adicionarLinhaLivre(
  projeto: Projeto,
  caminho: LatLng[],
  estilo: EstiloLinha,
): { projeto: Projeto; id: string } | null {
  const c = limparCaminho(caminho);
  if (c.length < 2) return null;
  const id = novoId("ln");
  const linha: LinhaLivre = { id, caminho: c, estilo, origem: "web" };
  return { projeto: tocar({ ...projeto, linhasLivres: [...projeto.linhasLivres, linha] }), id };
}

export function acharLinha(projeto: Projeto, id: string | null | undefined): LinhaLivre | undefined {
  if (!id) return undefined;
  return projeto.linhasLivres.find((l) => l.id === id);
}

export interface PatchLinha {
  estilo?: EstiloLinha;
  observacao?: string;
  caminho?: LatLng[];
  cerca?: DadosCerca;
  marcas?: MarcaCerca[];
}

export function editarLinhaLivre(projeto: Projeto, id: string, patch: PatchLinha): Projeto {
  return tocar({
    ...projeto,
    linhasLivres: projeto.linhasLivres.map((l) => (l.id === id ? { ...l, ...patch } : l)),
  });
}

export function removerLinhaLivre(projeto: Projeto, id: string): Projeto {
  return tocar({ ...projeto, linhasLivres: projeto.linhasLivres.filter((l) => l.id !== id) });
}

/**
 * Marcas perpendiculares a intervalos regulares ao longo de uma polilinha em mm de papel
 * (símbolo da cerca: linha com "tracinhos"). Devolve o `d` de um path ("M a L b M c L d…").
 */
export function marcasAoLongo(pts: [number, number][], passo = 6, meia = 0.9): string {
  const partes: string[] = [];
  let falta = passo / 2; // primeira marca a meio passo do início
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-6) continue;
    const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
    let d = falta;
    while (d <= len) {
      const cx = x0 + ux * d, cy = y0 + uy * d;
      partes.push(`M${(cx - uy * meia).toFixed(2)} ${(cy + ux * meia).toFixed(2)} L${(cx + uy * meia).toFixed(2)} ${(cy - ux * meia).toFixed(2)}`);
      d += passo;
    }
    falta = d - len;
  }
  return partes.join(" ");
}

/** Texto da cerca na prancha, ex.: "DIVISA 5FF" (5 fios, F+arame: F farpado, L liso, O ovalado) ou "CERCA TELA". */
export function rotuloCerca(c: DadosCerca | undefined): string {
  if (!c) return "";
  const manual = c.texto?.trim();
  if (manual) return manual.toUpperCase();
  const fin = c.finalidade?.trim().toUpperCase() ?? "";
  let arame = "";
  if (c.arame === "tela") arame = "TELA";
  else if (c.arame) {
    const letra = c.arame === "farpado" ? "F" : c.arame === "liso" ? "L" : "O";
    arame = `${c.fios && c.fios > 0 ? Math.round(c.fios) : ""}F${letra}`;
  } else if (c.fios && c.fios > 0) arame = `${Math.round(c.fios)}F`;
  return [fin, arame].filter(Boolean).join(" ");
}

/** Marcas "×" centradas na linha, a intervalos regulares (símbolo da cerca no CAD do projetista). */
export function marcasXAoLongo(pts: [number, number][], passo = 3.5, meia = 0.65): string {
  const partes: string[] = [];
  const k = Math.SQRT1_2;
  let falta = passo / 2;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-6) continue;
    const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
    let d = falta;
    while (d <= len) {
      const cx = x0 + ux * d, cy = y0 + uy * d;
      // duas diagonais a ±45° em relação à linha
      const ax = (ux - uy) * k, ay = (uy + ux) * k;
      const bx = (ux + uy) * k, by = (uy - ux) * k;
      partes.push(
        `M${(cx - ax * meia).toFixed(2)} ${(cy - ay * meia).toFixed(2)} L${(cx + ax * meia).toFixed(2)} ${(cy + ay * meia).toFixed(2)}`,
        `M${(cx - bx * meia).toFixed(2)} ${(cy - by * meia).toFixed(2)} L${(cx + bx * meia).toFixed(2)} ${(cy + by * meia).toFixed(2)}`,
      );
      d += passo;
    }
    falta = d - len;
  }
  return partes.join(" ");
}

/** Posição e ângulo (graus, legível — nunca de cabeça para baixo) para um texto ao longo da linha: meio do trecho mais longo. */
export function posicaoTextoLinha(pts: [number, number][], afastamento = 2.1): { x: number; y: number; ang: number } | null {
  let melhor = -1, len = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (l > len) { len = l; melhor = i; }
  }
  if (melhor < 0 || len < 1e-6) return null;
  const [x0, y0] = pts[melhor], [x1, y1] = pts[melhor + 1];
  let ang = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
  if (ang > 90) ang -= 180;
  if (ang <= -90) ang += 180;
  const r = (ang * Math.PI) / 180;
  // normal "para cima" no papel (y cresce para baixo): (sin, -cos)
  return { x: (x0 + x1) / 2 + Math.sin(r) * afastamento, y: (y0 + y1) / 2 - Math.cos(r) * afastamento, ang };
}

/**
 * Ponto da polilinha mais próximo de `p` (projeção ortogonal em plano local, em metros).
 * Devolve o ponto sobre a linha e a distância do clique.
 */
export function projetarNaLinha(caminho: LatLng[], p: LatLng): { pos: LatLng; distM: number } | null {
  if (caminho.length < 2) return null;
  const kLat = 111320;
  const kLng = 111320 * Math.cos((p.lat * Math.PI) / 180);
  const xy = (c: LatLng) => [(c.lng - p.lng) * kLng, (c.lat - p.lat) * kLat] as const;
  let melhor: { pos: LatLng; distM: number } | null = null;
  for (let i = 0; i + 1 < caminho.length; i++) {
    const [ax, ay] = xy(caminho[i]);
    const [bx, by] = xy(caminho[i + 1]);
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
    const qx = ax + t * dx, qy = ay + t * dy;
    const d = Math.hypot(qx, qy);
    if (!melhor || d < melhor.distM) {
      melhor = { pos: { lat: p.lat + qy / kLat, lng: p.lng + qx / kLng }, distM: d };
    }
  }
  return melhor;
}

/**
 * Troca o traçado da linha (vértices movidos/incluídos/excluídos no mapa). As marcas da cerca
 * (seccionamento/aterramento) acompanham: cada uma vai para o ponto mais próximo do traçado novo.
 * Exige ≥ 2 vértices; senão devolve o projeto sem mudança.
 */
export function editarCaminhoLinha(projeto: Projeto, id: string, caminho: LatLng[]): Projeto {
  const l = acharLinha(projeto, id);
  if (!l || caminho.length < 2) return projeto;
  const marcas = l.marcas?.map((m) => {
    const pr = projetarNaLinha(caminho, m.pos);
    return pr ? { ...m, pos: pr.pos } : m;
  });
  return editarLinhaLivre(projeto, id, { caminho, ...(marcas ? { marcas } : {}) });
}

/** Marca a cerca com seccionamento/aterramento no ponto da linha mais próximo do clique. */
export function adicionarMarcaCerca(
  projeto: Projeto,
  linhaId: string,
  tipo: MarcaCerca["tipo"],
  clique: LatLng,
): Projeto {
  const l = acharLinha(projeto, linhaId);
  if (!l) return projeto;
  const pr = projetarNaLinha(l.caminho, clique);
  if (!pr) return projeto;
  const marca: MarcaCerca = { id: novoId("mc"), tipo, pos: pr.pos };
  return editarLinhaLivre(projeto, linhaId, { marcas: [...(l.marcas ?? []), marca] });
}

export function editarMarcaCerca(
  projeto: Projeto,
  linhaId: string,
  marcaId: string,
  patch: Partial<Pick<MarcaCerca, "pos" | "sim">>,
): Projeto {
  const l = acharLinha(projeto, linhaId);
  if (!l) return projeto;
  return editarLinhaLivre(projeto, linhaId, {
    marcas: (l.marcas ?? []).map((m) => (m.id === marcaId ? { ...m, ...patch } : m)),
  });
}

export function removerMarcaCerca(projeto: Projeto, linhaId: string, marcaId: string): Projeto {
  const l = acharLinha(projeto, linhaId);
  if (!l) return projeto;
  const marcas = (l.marcas ?? []).filter((m) => m.id !== marcaId);
  return editarLinhaLivre(projeto, linhaId, { marcas: marcas.length ? marcas : undefined });
}

/** Estilos de linha livre que a prancha desenha (a "rede" solta do app não — vira trecho). */
export const ESTILOS_LINHA_PRANCHA: readonly EstiloLinha[] = ["cerca", "continua", "pontoTraco", "outro"];
