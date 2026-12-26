/**
 * Catálogo de cabos (E-03) — rede compacta Elektro (DIS-NOR-013).
 *
 * O cabo é atributo do TRECHO. A tração de projeto **H** (daN) por lança sai
 * daqui — é o que o motor de esforço (B4) usa para dimensionar estai.
 *
 * ⚠️ Os dados vêm do PACK_ELEKTRO (fonte única). Editar os valores = editar o
 * pack em `packs/elektro.ts`. Ver `claude/markfield-arquitetura-motor.md`.
 */
import { PACK_ELEKTRO, type CaboEntry } from "../packs/elektro";

/** Condição de vento/zona — escolhe a coluna da tabela de tração. */
export type CondicaoVento = "urbana" | "rural_alto" | "rural_medio_baixo";

export const ROTULO_CONDICAO: Record<CondicaoVento, string> = {
  urbana: "Urbana",
  rural_alto: "Rural (alta obstrução)",
  rural_medio_baixo: "Rural (média/baixa)",
};

/** Condição de vento padrão do piloto — vem do pack da distribuidora. */
export const CONDICAO_PADRAO: CondicaoVento = PACK_ELEKTRO.normas.condicaoPadrao;

/** Cabo do catálogo (compacto ou nu) — ver `CaboEntry` no pack da distribuidora. */
export type Cabo = CaboEntry;

/** Cabo padrão do piloto — vem do pack da distribuidora. */
export const CABO_PADRAO: string = PACK_ELEKTRO.normas.caboPadrao;

/** Catálogo de cabos — fonte: PACK_ELEKTRO (DIS-NOR-013). */
export const CABOS: Cabo[] = PACK_ELEKTRO.cabos;

/** Catálogo de condutores nus (rede rural) — fonte: PACK_ELEKTRO (DIS-NOR-018). */
export const CABOS_NUS: Cabo[] = PACK_ELEKTRO.cabosNus ?? [];

/** Nus que podem ser PROPOSTOS em obra nova (norma: CAA padronizados + CAL em zona salina). */
export const CABOS_NUS_PROJETO: Cabo[] = CABOS_NUS.filter((c) => c.uso !== "existente");

/** Tensão nominal da rede primária no rótulo do condutor (DIS-NOR-012 Anexo VIII: "3xS04 - 13,8 kV"). */
export const TENSAO_NOMINAL_REDE_KV = 13.8;

/** Acha um cabo (compacto ou nu) pelo código; cai no padrão quando ausente/desconhecido. */
export function acharCabo(codigo?: string): Cabo {
  const c = codigo ? (CABOS.find((x) => x.codigo === codigo) ?? CABOS_NUS.find((x) => x.codigo === codigo)) : undefined;
  return c ?? CABOS.find((x) => x.codigo === CABO_PADRAO) ?? CABOS[0];
}

/** O código existe no catálogo de cabos NUS? */
export function ehCaboNu(codigo?: string): boolean {
  return !!codigo && CABOS_NUS.some((x) => x.codigo === codigo);
}

/**
 * Texto do condutor no desenho (DIS-NOR-012 Anexo VIII, p.79–81):
 * nº de fases + material/bitola + tensão. Ex.: "3xS04 - 13,8 kV" (nu), "3xA35P(7,94) - 15 kV" (coberto).
 */
export function rotuloCondutor(codigo: string | undefined, fases: 1 | 2 | 3 = 3): string {
  const nu = codigo ? CABOS_NUS.find((x) => x.codigo === codigo) : undefined;
  if (nu?.codNorma) return `${fases}x${nu.codNorma} - ${String(TENSAO_NOMINAL_REDE_KV).replace(".", ",")} kV`;
  const cod = codigo ?? CABO_PADRAO;
  const e = CABOS.find((c) => c.codigo === cod);
  const diam = e?.cordoalhaDiametroMm
    ? e.cordoalhaDiametroMm.toFixed(2).replace(".", ",")
    : e?.diametroMm.toFixed(2).replace(".", ",") ?? "?";
  return `${fases}x${cod}(${diam}) - ${e ? e.tensaoKv : 15} kV`;
}

/** Tração de projeto H (daN) de um cabo na condição dada. */
export function tracaoDoCabo(codigo: string | undefined, condicao: CondicaoVento): number {
  return acharCabo(codigo).tracaoDaN[condicao];
}
