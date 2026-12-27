import type { Projeto } from "./model";
import { ehTipoNumerado } from "./model";

/**
 * Renumera os postes projetados na ordem da rota: fonte → carga (percurso em profundidade a partir
 * da fonte, pela topologia dos trechos). Só atua quando há fonte marcada; pontos não alcançados
 * pela rota seguem logo depois, na ordem em que já estavam. Existentes e genéricos não entram.
 */
export function renumerarPelaRota(projeto: Projeto): Projeto {
  const fonte = projeto.pontos.find((p) => p.ehFonte);
  if (!fonte) return projeto;

  const adj = new Map<string, string[]>();
  for (const p of projeto.pontos) adj.set(p.id, []);
  for (const t of projeto.trechos) {
    if (t.dePontoId && t.aPontoId && adj.has(t.dePontoId) && adj.has(t.aPontoId)) {
      adj.get(t.dePontoId)!.push(t.aPontoId);
      adj.get(t.aPontoId)!.push(t.dePontoId);
    }
  }

  // Percurso em profundidade (pré-ordem), iterativo; vizinhos na ordem dos trechos.
  const ordem: string[] = [];
  const visto = new Set<string>();
  const pilha = [fonte.id];
  while (pilha.length) {
    const cur = pilha.pop()!;
    if (visto.has(cur)) continue;
    visto.add(cur);
    ordem.push(cur);
    const viz = adj.get(cur) ?? [];
    for (let i = viz.length - 1; i >= 0; i--) if (!visto.has(viz[i])) pilha.push(viz[i]);
  }

  const numerado = (id: string) => {
    const p = projeto.pontos.find((x) => x.id === id);
    return !!p && ehTipoNumerado(p.tipo);
  };
  const seq = ordem.filter(numerado);
  // não alcançados: mantêm a ordem relativa atual (pelo número, depois pela posição na lista)
  const resto = projeto.pontos
    .filter((p) => ehTipoNumerado(p.tipo) && !visto.has(p.id))
    .sort((a, b) => (Number(a.numero) || 1e9) - (Number(b.numero) || 1e9))
    .map((p) => p.id);
  const novo = new Map<string, string>();
  [...seq, ...resto].forEach((id, i) => novo.set(id, String(i + 1)));

  let mudou = false;
  const pontos = projeto.pontos.map((p) => {
    const n = novo.get(p.id);
    if (n === undefined || p.numero === n) return p;
    mudou = true;
    return { ...p, numero: n };
  });
  return mudou ? { ...projeto, pontos } : projeto;
}
