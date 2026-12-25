import { ehTipoExistente, type Ponto, type Projeto } from "./model";
import type { EstruturaAtribuida } from "./estrutura";
import type { RedeModelada } from "./rede";
import { distanciaM } from "./vaos";
import { PACK_ELEKTRO } from "../packs/elektro";

/**
 * Validação de amarração (B4 / norma) — DIS-NOR-013 §6.17.3:
 * "não pode haver lance superior a 500 m sem amarração do cabo mensageiro".
 *
 * A amarração é feita por estruturas de **encabeçamento/ancoragem** (CE3, CE4,
 * CE3-CE3, CE3TR) e, naturalmente, por fins de linha / derivações / fonte. Aqui
 * percorremos cada **lance reto** (sequência de postes de linha CE1/CE2 entre
 * duas amarrações) e sinalizamos os que passam de 500 m — sugerindo inserir uma
 * **CE4**. O projetista resolve forçando CE4 (override) onde achar melhor
 * (ex.: numa travessia), o que quebra o lance e tira o aviso.
 */

/** Lance máximo sem amarração (m) — DIS-NOR-013 §6.17.3. Fonte: PACK_ELEKTRO. */
export const LANCE_MAX_AMARRACAO_M: number = PACK_ELEKTRO.normas.lanceMaxAmarracaoM;

const CODIGOS_AMARRACAO: readonly string[] = PACK_ELEKTRO.normas.codigosAmarracao;

/** Um poste "amarra" se é encabeçamento/ancoragem ou não é poste de linha (grau≠2). */
function ehAmarracao(codigo: string, grau: number): boolean {
  if (grau !== 2) return true; // fim, derivação, fonte, trafo
  return CODIGOS_AMARRACAO.some((c) => codigo.startsWith(c));
}

export interface LanceLongo {
  deId: string;
  ateId: string;
  comprimentoM: number;
}

/** Um poste do lance com a distância acumulada desde a amarração de início. */
interface NoLance {
  id: string;
  acc: number;
}

/** Adjacência + a função `amarra` (compartilhado por validar/propor). */
function contexto(
  projeto: Projeto,
  codigos: Map<string, EstruturaAtribuida>,
  rede: RedeModelada,
) {
  const porId = new Map(projeto.pontos.map((p) => [p.id, p]));
  const adj = new Map<string, Set<string>>();
  for (const p of projeto.pontos) adj.set(p.id, new Set());
  for (const t of projeto.trechos) {
    if (t.dePontoId && t.aPontoId && adj.has(t.dePontoId) && adj.has(t.aPontoId)) {
      adj.get(t.dePontoId)!.add(t.aPontoId);
      adj.get(t.aPontoId)!.add(t.dePontoId);
    }
  }
  const ehExist = (id: string): boolean => {
    const pt = porId.get(id);
    return Boolean(pt && ehTipoExistente(pt.tipo));
  };
  const amarra = (id: string): boolean => {
    if (ehExist(id)) return true; // rede existente: ponto de partida/fim do lance projetado
    const cod = codigos.get(id)?.codigo ?? "";
    const grau = rede.postes.get(id)?.grau ?? 0;
    return ehAmarracao(cod, grau);
  };
  return { porId, adj, amarra, ehExist };
}

/**
 * Percorre cada lance reto (entre duas amarrações) UMA vez, devolvendo a cadeia
 * de postes com distância acumulada. Callback recebe {início, fim, cadeia, comp}.
 */
function percorrerLances(
  projeto: Projeto,
  porId: Map<string, Ponto>,
  adj: Map<string, Set<string>>,
  amarra: (id: string) => boolean,
  visitar: (deId: string, ateId: string, cadeia: NoLance[], comp: number) => void,
): void {
  const vistos = new Set<string>();
  for (const p of projeto.pontos) {
    if (!amarra(p.id)) continue;
    for (const viz of adj.get(p.id) ?? []) {
      const b0 = porId.get(viz);
      if (!b0) continue;
      const cadeia: NoLance[] = [{ id: p.id, acc: 0 }];
      let prev = p.id;
      let cur = viz;
      let acc = distanciaM(porId.get(prev)!.wgs84, b0.wgs84);
      cadeia.push({ id: cur, acc });
      let guarda = 0;
      while (!amarra(cur) && guarda++ < 100000) {
        const prox = [...(adj.get(cur) ?? [])].find((v) => v !== prev);
        if (!prox) break;
        acc += distanciaM(porId.get(cur)!.wgs84, porId.get(prox)!.wgs84);
        prev = cur;
        cur = prox;
        cadeia.push({ id: cur, acc });
      }
      if (amarra(cur) && cur !== p.id) {
        const chave = [p.id, cur].sort().join("|");
        if (!vistos.has(chave)) {
          vistos.add(chave);
          visitar(p.id, cur, cadeia, acc);
        }
      }
    }
  }
}

/**
 * Lances retos acima de 500 m sem amarração. `codigos` e `rede` vêm do B3/B1.
 */
export function validarAmarracao(
  projeto: Projeto,
  codigos: Map<string, EstruturaAtribuida>,
  rede: RedeModelada,
): LanceLongo[] {
  const { porId, adj, amarra, ehExist } = contexto(projeto, codigos, rede);
  const lances: LanceLongo[] = [];
  percorrerLances(projeto, porId, adj, amarra, (deId, ateId, _cadeia, comp) => {
    if (ehExist(deId) && ehExist(ateId)) return; // lance só de rede existente
    if (comp > LANCE_MAX_AMARRACAO_M + 1e-6) lances.push({ deId, ateId, comprimentoM: comp });
  });
  return lances;
}

export interface SugestaoCE4 {
  pontoId: string;
  numero?: string;
  /** Posição do poste ao longo do lance (m desde a amarração de início). */
  posicaoM: number;
  /** Comprimento total do lance (m). */
  lanceComprimentoM: number;
}

/**
 * Genérico: para cada lance > `maxM`, divide em `⌈comp/maxM⌉` partes iguais e
 * sugere o **poste de linha existente mais próximo** de cada divisa (sem criar
 * poste solto). Base da CE4 (500 m) e do estribo temporário (300 m).
 */
function proporPontosEmLances(
  projeto: Projeto,
  codigos: Map<string, EstruturaAtribuida>,
  rede: RedeModelada,
  maxM: number,
): SugestaoCE4[] {
  const { porId, adj, amarra, ehExist } = contexto(projeto, codigos, rede);
  const sugestoes: SugestaoCE4[] = [];
  const jaSugerido = new Set<string>();
  percorrerLances(projeto, porId, adj, amarra, (deId, ateId, cadeia, comp) => {
    if (ehExist(deId) && ehExist(ateId)) return;
    if (comp <= maxM + 1e-6) return;
    const n = Math.ceil(comp / maxM);
    const passo = comp / n;
    const interiores = cadeia.filter((c) => c.id !== deId && c.id !== ateId);
    for (let k = 1; k < n; k++) {
      const alvo = k * passo;
      let melhor: { c: NoLance; d: number } | null = null;
      for (const c of interiores) {
        if (jaSugerido.has(c.id)) continue;
        const d = Math.abs(c.acc - alvo);
        if (!melhor || d < melhor.d) melhor = { c, d };
      }
      if (melhor) {
        jaSugerido.add(melhor.c.id);
        const pt = porId.get(melhor.c.id)!;
        sugestoes.push({ pontoId: melhor.c.id, numero: pt.numero, posicaoM: melhor.c.acc, lanceComprimentoM: comp });
      }
    }
  });
  return sugestoes;
}

/**
 * Propõe **onde colocar CE4** (E-01/A) — DIS-NOR-013 6.17.3, lance ≤ 500 m.
 * O projetista aceita (vira `estruturaManual="CE4"`), move, ou ignora.
 */
export function proporAmarracao(
  projeto: Projeto,
  codigos: Map<string, EstruturaAtribuida>,
  rede: RedeModelada,
): SugestaoCE4[] {
  return proporPontosEmLances(projeto, codigos, rede, LANCE_MAX_AMARRACAO_M);
}

/** Espaçamento máximo do estribo de espera (m) — DIS-NOR-013 §6.15.2. Fonte: PACK_ELEKTRO. */
export const LANCE_ESTRIBO_M: number = PACK_ELEKTRO.normas.lanceEstribosM;

/**
 * Códigos que são pontos de referência de aterramento para estribo de espera.
 * CE4 (ancoragem de cabo) NÃO conta — apenas encabeçamentos CE3/CE3TR e postes
 * de grau ≠ 2 (fonte, fim, derivação, trafo). A CE4 não está equipada para
 * aterramento temporário; a medição de 300 m é contínua entre os terminais.
 */
const CODIGOS_ESTRIBO_REF: readonly string[] = ["CE3", "CE3TR", "CE3-CE3"];

/**
 * Propõe pontos de **estribo de espera para aterramento temporário** — DIS-NOR-013
 * **6.15.2**: a cada 300 m de rede entre encabeçamentos e terminais (CE3, grau≠2).
 * CE4 não zera a contagem — é ancoragem de cabo, não ponto de aterramento.
 */
export function proporEstribos(
  projeto: Projeto,
  codigos: Map<string, EstruturaAtribuida>,
  rede: RedeModelada,
): SugestaoCE4[] {
  const porId = new Map(projeto.pontos.map((p) => [p.id, p]));
  const adj = new Map<string, Set<string>>();
  for (const p of projeto.pontos) adj.set(p.id, new Set());
  for (const t of projeto.trechos) {
    if (t.dePontoId && t.aPontoId && adj.has(t.dePontoId) && adj.has(t.aPontoId)) {
      adj.get(t.dePontoId)!.add(t.aPontoId);
      adj.get(t.aPontoId)!.add(t.dePontoId);
    }
  }
  // Referência de estribo: grau≠2 (fonte, fim, derivação, trafo) OU CE3/CE3TR.
  // CE4 NÃO conta: a contagem de 300 m não é zerada por ancoragem.
  const amaEstribo = (id: string): boolean => {
    const pt = porId.get(id);
    if (pt && ehTipoExistente(pt.tipo)) return true;
    const cod = codigos.get(id)?.codigo ?? "";
    const grau = rede.postes.get(id)?.grau ?? 0;
    if (grau !== 2) return true;
    return CODIGOS_ESTRIBO_REF.some((c) => cod.startsWith(c));
  };

  const sugestoes: SugestaoCE4[] = [];
  const jaSugerido = new Set<string>();
  const existP = (id: string) => {
    const pt = porId.get(id);
    return Boolean(pt && ehTipoExistente(pt.tipo));
  };
  percorrerLances(projeto, porId, adj, amaEstribo, (deId, ateId, cadeia, comp) => {
    if (existP(deId) && existP(ateId)) return;
    if (comp <= LANCE_ESTRIBO_M + 1e-6) return;
    const n = Math.ceil(comp / LANCE_ESTRIBO_M);
    const passo = comp / n;
    const interiores = cadeia.filter((c) => c.id !== deId && c.id !== ateId);
    for (let k = 1; k < n; k++) {
      const alvo = k * passo;
      let melhor: { c: { id: string; acc: number }; d: number } | null = null;
      for (const c of interiores) {
        if (jaSugerido.has(c.id)) continue;
        const d = Math.abs(c.acc - alvo);
        if (!melhor || d < melhor.d) melhor = { c, d };
      }
      if (melhor) {
        jaSugerido.add(melhor.c.id);
        const pt = porId.get(melhor.c.id)!;
        sugestoes.push({ pontoId: melhor.c.id, numero: pt.numero, posicaoM: melhor.c.acc, lanceComprimentoM: comp });
      }
    }
  });
  return sugestoes;
}
