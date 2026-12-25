import { ehTipoExistente, type LatLng, type Projeto, type Trecho } from "./model";

/**
 * Geometria desenhável de um trecho: o `caminho` explícito, ou — quando o arquivo
 * só traz a topologia (`dePontoId`/`aPontoId`, como o app v1.1.8 envia) — a reta
 * entre os dois pontos. `undefined` se não houver como desenhar.
 */
export function caminhoDoTrecho(
  trecho: Trecho,
  porId: Map<string, { wgs84: LatLng }>,
): LatLng[] | undefined {
  if (trecho.caminho && trecho.caminho.length >= 2) return trecho.caminho;
  const de = trecho.dePontoId ? porId.get(trecho.dePontoId) : undefined;
  const a = trecho.aPontoId ? porId.get(trecho.aPontoId) : undefined;
  if (de && a) return [de.wgs84, a.wgs84];
  return undefined;
}

export function mapaDePontos(projeto: Projeto): Map<string, { wgs84: LatLng }> {
  return new Map(projeto.pontos.map((p) => [p.id, p]));
}

/**
 * O trecho é rede **existente** (não projetada)? `situacao: "existente"`; ou, sem
 * situação informada, quando liga dois pontos de rede existente.
 */
export function trechoEhExistente(
  trecho: Trecho,
  porId: Map<string, { tipo?: string }>,
): boolean {
  if (trecho.situacao) return trecho.situacao === "existente";
  const de = trecho.dePontoId ? porId.get(trecho.dePontoId) : undefined;
  const a = trecho.aPontoId ? porId.get(trecho.aPontoId) : undefined;
  return Boolean(de && a && ehTipoExistente(de.tipo as never) && ehTipoExistente(a.tipo as never));
}
