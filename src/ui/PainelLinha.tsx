import type { LinhaLivre, EstiloLinha } from "../domain/model";
import { ESTILOS_LINHA, comprimentoLinhaM } from "../domain/linhas";

/** Painel da linha livre selecionada (cerca, caminho, córrego…): estilo, observação, comprimento. */
interface Props {
  linha: LinhaLivre;
  onEditar: (patch: { estilo?: EstiloLinha; observacao?: string }) => void;
  onExcluir: () => void;
  onFechar: () => void;
}

export function PainelLinha({ linha, onEditar, onExcluir, onFechar }: Props) {
  const comp = comprimentoLinhaM(linha.caminho);
  return (
    <aside className="painel">
      <div className="painel-topo">
        <strong>Linha</strong>
        <button className="painel-x" onClick={onFechar} aria-label="Fechar">
          ×
        </button>
      </div>
      <div className="vao-nota">Traçado auxiliar (não é rede): aparece na prancha e no DXF.</div>

      <label className="campo">
        <span>Tipo</span>
        <select
          value={linha.estilo && ESTILOS_LINHA.some((e) => e.id === linha.estilo) ? linha.estilo : "continua"}
          onChange={(e) => onEditar({ estilo: e.target.value as EstiloLinha })}
        >
          {ESTILOS_LINHA.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nome}
            </option>
          ))}
        </select>
      </label>

      <label className="campo">
        <span>Observação</span>
        <textarea
          rows={2}
          defaultValue={linha.observacao ?? ""}
          onBlur={(e) => onEditar({ observacao: e.target.value })}
        />
      </label>

      <div className="painel-vao">
        <div className="rede-linha">
          <span>Comprimento</span>
          <strong>{comp.toFixed(1)} m</strong>
        </div>
        <div className="rede-linha">
          <span>Vértices</span>
          <strong>{linha.caminho.length}</strong>
        </div>
        <div className="rede-linha">
          <span>Origem</span>
          <strong>{linha.origem === "campo" ? "Campo (app)" : "Escritório (web)"}</strong>
        </div>
      </div>

      <button className="btn-excluir" onClick={onExcluir}>
        Excluir linha
      </button>
    </aside>
  );
}
