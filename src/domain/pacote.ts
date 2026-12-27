import type { Projeto } from "./model";

/**
 * Pacote do projeto = concessionária + tipo de projeto (decisão do Igor, 27/12/2026).
 *
 * O arquivo do app é um LEVANTAMENTO (`meta.tipo = "levantamento"`, sem `meta.pacote`). Ele só
 * vira PROJETO quando o usuário escolhe concessionária e tipo ("Deseja criar projeto?"); o projeto
 * é uma CÓPIA — o levantamento original fica como veio do campo. A escolha vai em `meta.pacote`
 * (campo aditivo; o app ignora).
 *
 * Por ora só a Neoenergia (Elektro-SP) e 3 tipos, que seguem os checklists oficiais de projeto
 * particular. Os documentos de cada tipo ficam no pacote da concessionária (dados), não aqui.
 */
export type ConcessionariaId = "neoenergia-elektro";
export type TipoProjetoId = "posto-transformacao" | "remocao-rede" | "compartilhamento";

export interface PacoteProjeto {
  concessionaria: ConcessionariaId;
  tipoProjeto: TipoProjetoId;
}

export interface InfoConcessionaria {
  id: ConcessionariaId;
  nome: string;
  detalhe: string;
}

export interface InfoTipoProjeto {
  id: TipoProjetoId;
  nome: string;
  descricao: string;
}

export const CONCESSIONARIAS: InfoConcessionaria[] = [
  { id: "neoenergia-elektro", nome: "Neoenergia", detalhe: "Elektro — São Paulo" },
];

export const TIPOS_PROJETO: InfoTipoProjeto[] = [
  {
    id: "posto-transformacao",
    nome: "Posto de transformação",
    descricao: "Com ou sem extensão de rede · ND.20 / ND.21",
  },
  {
    id: "remocao-rede",
    nome: "Remoção de rede",
    descricao: "Rural ou urbana · primária, secundária ou ambas",
  },
  {
    id: "compartilhamento",
    nome: "Compartilhamento de infraestrutura",
    descricao: "Rede elétrica com redes de telecomunicação",
  },
];

export function nomeTipoProjeto(id: TipoProjetoId | undefined): string {
  return TIPOS_PROJETO.find((t) => t.id === id)?.nome ?? "";
}

export function nomeConcessionaria(id: ConcessionariaId | undefined): string {
  const c = CONCESSIONARIAS.find((x) => x.id === id);
  return c ? `${c.nome} (${c.detalhe})` : "";
}

/** O arquivo é um levantamento de campo (do app) que ainda não virou projeto? */
export function ehLevantamento(p: Projeto): boolean {
  return p.meta.tipo === "levantamento" && !p.meta.pacote;
}

/** Projeto que não é levantamento mas ainda não tem concessionária/tipo (arquivo antigo, KML…). */
export function semPacote(p: Projeto): boolean {
  return !p.meta.pacote && p.meta.tipo !== "levantamento";
}

/** Grava concessionária + tipo no projeto (classificação no próprio arquivo). */
export function definirPacote(projeto: Projeto, pacote: PacoteProjeto, agora = new Date().toISOString()): Projeto {
  return {
    ...projeto,
    meta: { ...projeto.meta, pacote, concessionaria: "neoenergia", atualizadoEm: agora },
  };
}

/**
 * Cria o PROJETO a partir de um levantamento: cópia independente (o levantamento não é alterado).
 * - o projeto ganha `meta.pacote` e `meta.levantamentoOrigem` (qual levantamento o gerou);
 * - perde o `projetoId` do app, para o app não confundir o projeto com o mesmo levantamento.
 */
export function criarProjetoDeLevantamento(
  lev: Projeto,
  dados: { nome: string; pacote: PacoteProjeto },
  agora = new Date().toISOString(),
): Projeto {
  const copia = structuredClone(lev);
  const { projetoId, ...metaSemId } = copia.meta;
  return {
    ...copia,
    meta: {
      ...metaSemId,
      nome: dados.nome,
      pacote: dados.pacote,
      concessionaria: "neoenergia",
      levantamentoOrigem: { projetoId, nome: lev.meta.nome },
      criadoEm: agora,
      atualizadoEm: agora,
    },
  };
}
