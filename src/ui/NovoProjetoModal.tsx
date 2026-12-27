import { useEffect, useRef, useState } from "react";
import {
  CONCESSIONARIAS,
  TIPOS_PROJETO,
  type ConcessionariaId,
  type PacoteProjeto,
  type TipoProjetoId,
} from "../domain/pacote";

/**
 * Criação de projeto: concessionária + tipo de projeto (+ nome).
 * Três usos:
 * - "novo": projeto novo do zero;
 * - "levantamento": "Deseja criar um projeto?" a partir de um levantamento do app (vira uma cópia);
 * - "classificar": arquivo que ainda não tem concessionária/tipo (só grava a escolha).
 */
interface Props {
  modo?: "novo" | "levantamento" | "classificar";
  nomeInicial?: string;
  onConfirmar: (nome: string, pacote: PacoteProjeto) => void;
  /** Fecha sem criar ("Só visualizar" no modo levantamento). */
  onCancelar: () => void;
}

export function NovoProjetoModal({ modo = "novo", nomeInicial = "", onConfirmar, onCancelar }: Props) {
  const [nome, setNome] = useState(nomeInicial);
  const [concessionaria, setConcessionaria] = useState<ConcessionariaId>(CONCESSIONARIAS[0].id);
  const [tipo, setTipo] = useState<TipoProjetoId | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (modo !== "classificar") inputRef.current?.focus();
  }, [modo]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancelar();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onCancelar]);

  const precisaNome = modo !== "classificar";
  const podeCriar = tipo !== null && (!precisaNome || nome.trim().length > 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!podeCriar || !tipo) return;
    onConfirmar(nome.trim(), { concessionaria, tipoProjeto: tipo });
  };

  const titulo =
    modo === "levantamento" ? "Deseja criar um projeto?" : modo === "classificar" ? "Definir tipo de projeto" : "Novo projeto";
  const botao = modo === "classificar" ? "Definir" : "Criar projeto";

  return (
    <div className="np-overlay" onClick={(e) => { if (e.target === e.currentTarget) onCancelar(); }}>
      <div className="np-modal" role="dialog" aria-modal="true" aria-label={titulo}>
        <div className="np-header">
          <span className="np-title">{titulo}</span>
          <button className="np-close" onClick={onCancelar} aria-label="Fechar">✕</button>
        </div>

        <form className="np-body" onSubmit={handleSubmit}>
          {modo === "levantamento" && (
            <p className="np-intro">
              Este arquivo é um <strong>levantamento de campo</strong>. Para projetar, crie um projeto a partir dele:
              o levantamento original continua como veio do campo, e o projeto é uma cópia onde você trabalha.
            </p>
          )}

          {precisaNome && (
            <label className="np-field">
              <span className="np-label">Nome do projeto</span>
              <input
                ref={inputRef}
                className="np-input"
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="ex: Ampliação Vila Nova – Trecho 3"
                autoComplete="off"
              />
            </label>
          )}

          <label className="np-field">
            <span className="np-label">Concessionária</span>
            <select
              className="np-select"
              value={concessionaria}
              onChange={(e) => setConcessionaria(e.target.value as ConcessionariaId)}
            >
              {CONCESSIONARIAS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome} — {c.detalhe}
                </option>
              ))}
              <option disabled>Outras concessionárias — em breve</option>
            </select>
          </label>

          <div className="np-field" role="radiogroup" aria-label="Tipo de projeto">
            <span className="np-label">Tipo de projeto</span>
            <div className="np-tipos">
              {TIPOS_PROJETO.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  role="radio"
                  aria-checked={tipo === t.id}
                  className={`np-tipo${tipo === t.id ? " on" : ""}`}
                  onClick={() => setTipo(t.id)}
                >
                  <strong>{t.nome}</strong>
                  <small>{t.descricao}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="np-actions">
            <button type="button" className="np-btn-cancel" onClick={onCancelar}>
              {modo === "levantamento" ? "Só visualizar" : "Cancelar"}
            </button>
            <button type="submit" className="np-btn-criar" disabled={!podeCriar}>
              {botao}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
