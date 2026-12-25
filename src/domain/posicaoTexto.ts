import type { Ponto, Projeto } from "./model";

/**
 * Posição do texto ao lado de um poste existente — mesma convenção do balão:
 * 0 = cima-direita · 1 = cima-esquerda · 2 = baixo-direita · 3 = baixo-esquerda.
 *
 * Se o usuário já escolheu (`balaoPos`), vale a escolha. Senão, escolhe
 * automaticamente o canto mais afastado das linhas de rede ligadas ao poste,
 * para o texto não cair em cima da rede.
 */
export function posicaoTextoPonto(projeto: Projeto, ponto: Ponto): number {
  if (ponto.balaoPos !== undefined) return ((ponto.balaoPos % 4) + 4) % 4;
  const porId = new Map(projeto.pontos.map((p) => [p.id, p]));
  const cosLat = Math.cos((ponto.wgs84.lat * Math.PI) / 180);
  const eixos: Array<[number, number]> = []; // vetores (leste, norte) das linhas que saem do poste
  for (const t of projeto.trechos) {
    const outroId = t.dePontoId === ponto.id ? t.aPontoId : t.aPontoId === ponto.id ? t.dePontoId : undefined;
    const outro = outroId ? porId.get(outroId) : undefined;
    if (!outro) continue;
    const dx = (outro.wgs84.lng - ponto.wgs84.lng) * cosLat;
    const dy = outro.wgs84.lat - ponto.wgs84.lat;
    const n = Math.hypot(dx, dy);
    if (n > 0) eixos.push([dx / n, dy / n]);
  }
  if (eixos.length === 0) return 0;
  const cantos: Array<[number, number]> = [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ].map(([x, y]) => [x * Math.SQRT1_2, y * Math.SQRT1_2] as [number, number]);
  let melhor = 0;
  let melhorScore = -1;
  cantos.forEach((c, i) => {
    // distância angular ao eixo mais próximo (|seno| do ângulo — linha não tem sentido)
    // e também ao sentido real da linha, para não encostar na ponta.
    let score = Infinity;
    for (const [ux, uy] of eixos) {
      const cos = c[0] * ux + c[1] * uy; // -1..1
      score = Math.min(score, Math.acos(Math.max(-1, Math.min(1, cos)))); // ângulo ao sentido da linha
    }
    // empate → prefere "cima" (índices menores)
    if (score > melhorScore + 1e-9) {
      melhorScore = score;
      melhor = i;
    }
  });
  return melhor;
}
