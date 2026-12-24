/**
 * Observação de ponto → linhas curtas para desenhar ao lado do símbolo de um
 * poste existente (prancha/DXF). Respeita quebras de linha digitadas, quebra por
 * palavra e corta palavras maiores que a largura. Limita o nº de linhas
 * (a última leva "…" se houver corte).
 */
export function quebrarObservacao(texto: string | undefined, maxChars = 18, maxLinhas = 4): string[] {
  const bruto = (texto ?? "").replace(/\r/g, "").trim();
  if (!bruto) return [];
  const linhas: string[] = [];
  for (const par of bruto.split("\n")) {
    const palavras = par.trim().split(/\s+/).filter(Boolean);
    let atual = "";
    for (let w of palavras) {
      while (w.length > maxChars) {
        if (atual) {
          linhas.push(atual);
          atual = "";
        }
        linhas.push(w.slice(0, maxChars));
        w = w.slice(maxChars);
      }
      const cand = atual ? `${atual} ${w}` : w;
      if (cand.length > maxChars) {
        linhas.push(atual);
        atual = w;
      } else {
        atual = cand;
      }
    }
    if (atual) linhas.push(atual);
  }
  if (linhas.length <= maxLinhas) return linhas;
  const cortado = linhas.slice(0, maxLinhas);
  cortado[maxLinhas - 1] = cortado[maxLinhas - 1].slice(0, Math.max(0, maxChars - 1)) + "…";
  return cortado;
}
