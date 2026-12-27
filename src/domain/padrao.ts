import type { Ponto, Projeto } from "./model";
import { ehTipoPadrao, ehTipoTrafo } from "./model";
import { distanciaM } from "./vaos";

/**
 * Padrão de entrada do cliente × transformador.
 * Regra do projetista (blueprint V1): o transformador fica a no máximo `limiteM` do padrão
 * (30 m no pacote Elektro/Neoenergia). O limite vem do PACOTE da concessionária, não do código.
 */
export interface VerificacaoPadrao {
  padraoId: string;
  /** Transformador mais próximo (proposto ou existente); ausente se não há nenhum. */
  trafoId?: string;
  trafoNumero?: string;
  trafoExistente?: boolean;
  distanciaM?: number;
  limiteM: number;
  /** `true` dentro do limite; `false` acima; `null` sem transformador para comparar. */
  ok: boolean | null;
}

export function verificarPadrao(projeto: Projeto, padrao: Ponto, limiteM: number): VerificacaoPadrao {
  let melhor: { p: Ponto; d: number } | null = null;
  for (const p of projeto.pontos) {
    if (!ehTipoTrafo(p.tipo)) continue;
    const d = distanciaM(padrao.wgs84, p.wgs84);
    if (!melhor || d < melhor.d) melhor = { p, d };
  }
  if (!melhor) return { padraoId: padrao.id, limiteM, ok: null };
  return {
    padraoId: padrao.id,
    trafoId: melhor.p.id,
    trafoNumero: melhor.p.numero,
    trafoExistente: melhor.p.tipo === "transformadorExistente",
    distanciaM: melhor.d,
    limiteM,
    ok: melhor.d <= limiteM,
  };
}

/** Verificação de todos os padrões do projeto (por id do padrão). */
export function verificarPadroes(projeto: Projeto, limiteM: number): Map<string, VerificacaoPadrao> {
  const out = new Map<string, VerificacaoPadrao>();
  for (const p of projeto.pontos) if (ehTipoPadrao(p.tipo)) out.set(p.id, verificarPadrao(projeto, p, limiteM));
  return out;
}
