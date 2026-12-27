import type { EstiloLinha, LatLng, LinhaLivre, Projeto } from "./model";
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

/** Estilos de linha livre que a prancha desenha (a "rede" solta do app não — vira trecho). */
export const ESTILOS_LINHA_PRANCHA: readonly EstiloLinha[] = ["cerca", "continua", "pontoTraco", "outro"];
