import type { Projeto } from "./model";
import { ehTipoExistente } from "./model";
import { paraUtm } from "../geo/utm";
import { trechoEhExistente } from "./trechos";
import { LIMITE_TANGENTE_GRAUS } from "./rede";

/**
 * Ângulos de rede para mostrar na prancha.
 *
 * - **Deflexão**: onde a rede muda de direção (poste novo com 2 vizinhos e deflexão acima do
 *   limite de tangente), e onde a rede nova sai da ponta de uma rede existente com desvio.
 *   Mede-se o desvio em relação à CONTINUAÇÃO da linha (0° = reto).
 * - **Derivação**: poste com 3+ trechos onde há rede existente e rede nova; para cada ramal NOVO,
 *   o ângulo ENTRE as redes (ramal × trecho existente mais próximo), de 0° a 180°
 *   (ramal perpendicular = 90°). Decisão do Igor, 27/12/2026.
 */
export interface AnguloRede {
  pontoId: string;
  tipo: "deflexao" | "derivacao";
  graus: number;
  /**
   * Os dois raios que definem o ângulo (vizinhos do poste):
   * - deflexão: `a` = vizinho de CHEGADA (o raio é a continuação da linha, no sentido oposto a ele),
   *   `b` = vizinho de SAÍDA;
   * - derivação: `a` = vizinho existente mais próximo, `b` = vizinho do ramal novo (ambos raios saem do poste).
   */
  a: string;
  b: string;
}

type Utm = { easting: number; northing: number };

function anguloEntre(p: Utm, a: Utm, b: Utm): number {
  const vax = a.easting - p.easting, vay = a.northing - p.northing;
  const vbx = b.easting - p.easting, vby = b.northing - p.northing;
  const la = Math.hypot(vax, vay), lb = Math.hypot(vbx, vby);
  if (la === 0 || lb === 0) return 0;
  const cos = Math.min(1, Math.max(-1, (vax * vbx + vay * vby) / (la * lb)));
  return (Math.acos(cos) * 180) / Math.PI;
}

export function angulosDaRede(projeto: Projeto): AnguloRede[] {
  const porId = new Map(projeto.pontos.map((p) => [p.id, p]));
  const utm = new Map(projeto.pontos.map((p) => [p.id, paraUtm(p.wgs84)]));
  // pernas de cada poste: vizinho -> é rede existente?
  const pernas = new Map<string, Map<string, boolean>>();
  for (const t of projeto.trechos) {
    if (!t.dePontoId || !t.aPontoId || t.dePontoId === t.aPontoId) continue;
    if (!porId.has(t.dePontoId) || !porId.has(t.aPontoId)) continue;
    const ex = trechoEhExistente(t, porId);
    for (const [x, y] of [[t.dePontoId, t.aPontoId], [t.aPontoId, t.dePontoId]]) {
      if (!pernas.has(x)) pernas.set(x, new Map());
      // se o mesmo par aparece duas vezes, vale "existente" só se todos forem existentes
      const antes = pernas.get(x)!.get(y);
      pernas.get(x)!.set(y, antes === undefined ? ex : antes && ex);
    }
  }

  const out: AnguloRede[] = [];
  for (const p of projeto.pontos) {
    const mapa = pernas.get(p.id);
    if (!mapa) continue;
    const pu = utm.get(p.id)!;
    const pernasP = [...mapa.entries()].map(([viz, ex]) => ({ viz, ex }));
    const novas = pernasP.filter((l) => !l.ex);
    const exist = pernasP.filter((l) => l.ex);

    if (pernasP.length === 2) {
      let chegada: string, saida: string;
      if (novas.length === 2) {
        if (ehTipoExistente(p.tipo)) continue; // só postes novos
        chegada = novas[0].viz;
        saida = novas[1].viz;
      } else if (novas.length === 1 && exist.length === 1) {
        chegada = exist[0].viz; // continuação da rede existente
        saida = novas[0].viz;
      } else continue;
      const interior = anguloEntre(pu, utm.get(chegada)!, utm.get(saida)!);
      const defl = 180 - interior;
      if (defl > LIMITE_TANGENTE_GRAUS) out.push({ pontoId: p.id, tipo: "deflexao", graus: defl, a: chegada, b: saida });
    } else if (pernasP.length >= 3 && exist.length >= 1 && novas.length >= 1) {
      for (const n of novas) {
        let melhor: { viz: string; ang: number } | null = null;
        for (const e of exist) {
          const ang = anguloEntre(pu, utm.get(e.viz)!, utm.get(n.viz)!);
          if (!melhor || ang < melhor.ang) melhor = { viz: e.viz, ang };
        }
        if (melhor) out.push({ pontoId: p.id, tipo: "derivacao", graus: melhor.ang, a: melhor.viz, b: n.viz });
      }
    }
  }
  return out;
}
