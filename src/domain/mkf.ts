/**
 * Contrato .mkf — Markfield Project File.
 *
 * Formato nativo do ecossistema (DRS RD-04). É um ZIP com:
 *   - manifest.json  → versão/app/data (metadados do pacote)
 *   - projeto.json   → o modelo íntegro COM IDs (domain/model.ts)
 *   - fotos/         → os arquivos de imagem referenciados
 *
 * ⚠️ CONTRATO COMPARTILHADO COM O APP. Qualquer mudança de campo aqui precisa
 * ser alinhada com o chat do app ANTES de implementar (DRS §5, "Regra de ouro").
 *
 * Este arquivo define o esquema e a leitura/escrita do JSON. O empacotamento
 * ZIP em si (com as fotos) fica numa camada de io/ que usa uma lib de zip;
 * aqui tratamos apenas da parte estruturada, que é a que exige contrato.
 */

import { normalizarTipoPonto, type Ponto, type Projeto } from "./model";
import { semDadosBdgd } from "./prancha";

/** Versão atual do contrato .mkf. Incrementar exige migração + alinhar com o app. */
export const MKF_VERSION = "1.0.0" as const;

/** Metadados do pacote .mkf (manifest.json). */
export interface MkfManifest {
  /** Versão do contrato .mkf que gerou este arquivo. */
  mkfVersion: string;
  /** Qual app/ferramenta gerou (ex.: "markfield-web/0.1.0", "markfield-app/1.0.2"). */
  geradoPor: string;
  /** Data de geração (ISO 8601). */
  geradoEm: string;
}

/** Estrutura completa do conteúdo estruturado de um .mkf. */
export interface MkfPayload {
  manifest: MkfManifest;
  projeto: Projeto;
}

/** Monta o payload estruturado a partir de um projeto em memória. */
export function montarMkf(projeto: Projeto, geradoPor: string): MkfPayload {
  return {
    manifest: {
      mkfVersion: MKF_VERSION,
      geradoPor,
      geradoEm: new Date().toISOString(),
    },
    projeto: comAreaSemBdgd(projeto),
  };
}

/** BDGD é só consulta: remove do projeto qualquer dado capturado da BDGD (ver `semDadosBdgd`). */
function comAreaSemBdgd(projeto: Projeto): Projeto {
  if (!projeto.areaBdgd) return projeto;
  const { areaBdgd, ...resto } = projeto;
  const limpa = semDadosBdgd(areaBdgd);
  return (limpa ? { ...resto, areaBdgd: limpa } : resto) as Projeto;
}

/** Serializa o payload para os textos de manifest.json e projeto.json. */
export function serializarMkf(payload: MkfPayload): {
  manifestJson: string;
  projetoJson: string;
} {
  return {
    manifestJson: JSON.stringify(payload.manifest, null, 2),
    projetoJson: JSON.stringify(restaurarTiposOriginais(payload.projeto), null, 2),
  };
}

/**
 * Devolve, no JSON de saída, o `tipo` original de pontos cujo símbolo o Web não
 * conhecia (adendo v1.1.8: "valor desconhecido vira genérico" só no Web; o app
 * pode conhecer o tipo). Só mexe nos pontos que têm `tipoOriginal`.
 */
function restaurarTiposOriginais(projeto: Projeto): Projeto {
  if (!projeto.pontos.some((p) => p.tipoOriginal !== undefined)) return projeto;
  return {
    ...projeto,
    pontos: projeto.pontos.map((p) => {
      if (p.tipoOriginal === undefined) return p;
      const { tipoOriginal, ...resto } = p;
      return { ...resto, tipo: tipoOriginal as Ponto["tipo"] };
    }),
  };
}

/**
 * Lê e valida (superficialmente) os JSONs de um .mkf.
 * A validação profunda de esquema entra depois (ex.: zod); por ora garantimos
 * o mínimo para falhar cedo e com mensagem clara.
 */
export function lerMkf(manifestJson: string, projetoJson: string): MkfPayload {
  const manifest = JSON.parse(manifestJson) as MkfManifest;
  const projeto = JSON.parse(projetoJson) as Projeto;

  if (!manifest.mkfVersion) {
    throw new Error("manifest.json inválido: falta mkfVersion.");
  }
  if (projeto.schemaVersion !== 1) {
    throw new Error(
      `projeto.json com schemaVersion não suportado: ${String(
        (projeto as { schemaVersion?: unknown }).schemaVersion,
      )}`,
    );
  }
  const limpo = comAreaSemBdgd(projeto);
  if (limpo !== projeto) {
    delete (projeto as { areaBdgd?: unknown }).areaBdgd;
    if (limpo.areaBdgd) projeto.areaBdgd = limpo.areaBdgd;
  }
  // Adendo v1.1.8: `pontos[].tipo` desconhecido vira "generico" — o ponto NUNCA
  // é descartado e o valor original é guardado para o re-export.
  if (Array.isArray(projeto.pontos)) {
    projeto.pontos = projeto.pontos.map((p) => {
      const tipo = normalizarTipoPonto((p as { tipo?: unknown }).tipo);
      const bruto = (p as { tipo?: unknown }).tipo;
      if (tipo === bruto) return p;
      return typeof bruto === "string" ? { ...p, tipo, tipoOriginal: bruto } : { ...p, tipo };
    });
  }
  return { manifest, projeto };
}
