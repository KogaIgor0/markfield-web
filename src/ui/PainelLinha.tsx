import type { LinhaLivre, EstiloLinha, DadosCerca } from "../domain/model";
import { ESTILOS_LINHA, comprimentoLinhaM, rotuloCerca } from "../domain/linhas";

/** Painel da linha livre selecionada (cerca, caminho, córrego…): estilo, observação, comprimento. */
interface Props {
  linha: LinhaLivre;
  onEditar: (patch: { estilo?: EstiloLinha; observacao?: string; cerca?: DadosCerca }) => void;
  /** Marcando no mapa: o próximo clique coloca esse símbolo sobre a cerca. */
  marcando?: "seccionamento" | "aterramento" | null;
  onMarcar?: (tipo: "seccionamento" | "aterramento" | null) => void;
  onRemoverMarca?: (id: string) => void;
  onExcluir: () => void;
  onFechar: () => void;
}

export function PainelLinha({ linha, marcando, onMarcar, onRemoverMarca, onEditar, onExcluir, onFechar }: Props) {
  const comp = comprimentoLinhaM(linha.caminho);
  const c: DadosCerca = linha.cerca ?? {};
  const gravarCerca = (p: Partial<DadosCerca>) => {
    const novo: DadosCerca = { ...c, ...p };
    for (const k of Object.keys(novo) as (keyof DadosCerca)[]) {
      if (novo[k] === undefined || novo[k] === "" || (typeof novo[k] === "number" && Number.isNaN(novo[k]))) delete novo[k];
    }
    onEditar({ cerca: Object.keys(novo).length ? novo : undefined });
  };
  const enterBlur = (ev: React.KeyboardEvent) => {
    if (ev.key === "Enter") (ev.target as HTMLElement).blur();
  };
  return (
    <aside className="painel">
      <div className="painel-topo">
        <strong>Linha</strong>
        <button className="painel-x" onClick={onFechar} aria-label="Fechar">
          ×
        </button>
      </div>
      <div className="vao-nota">Traçado auxiliar (não é rede): aparece na prancha e no DXF.</div>
      <div className="vao-nota">
        Editar no mapa: arraste as bolinhas dos vértices; arraste a bolinha clara no meio de um trecho para criar
        um vértice; duplo clique num vértice o exclui.
      </div>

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

      {linha.estilo === "cerca" && (
        <div className="painel-padrao">
          <div className="painel-sub">Cerca — texto na prancha</div>
          <label className="campo">
            <span>Finalidade</span>
            <select value={c.finalidade ?? ""} onChange={(e) => gravarCerca({ finalidade: e.target.value || undefined })}>
              <option value="">—</option>
              <option value="DIVISA">DIVISA</option>
              <option value="CERCA">CERCA</option>
              <option value="CERCA INTERNA">CERCA INTERNA</option>
              <option value="CURRAL">CURRAL</option>
            </select>
          </label>
          <div className="coord-linha">
            <label className="campo campo-mini">
              <span>Arame</span>
              <select value={c.arame ?? ""} onChange={(e) => gravarCerca({ arame: (e.target.value || undefined) as DadosCerca["arame"] })}>
                <option value="">—</option>
                <option value="farpado">Farpado</option>
                <option value="liso">Liso</option>
                <option value="ovalado">Ovalado</option>
                <option value="tela">Tela</option>
              </select>
            </label>
            <label className="campo campo-mini">
              <span>Nº de fios</span>
              <input
                type="text"
                inputMode="numeric"
                defaultValue={c.fios ?? ""}
                disabled={c.arame === "tela"}
                onBlur={(e) => {
                  const n = Number(e.target.value.trim());
                  gravarCerca({ fios: Number.isFinite(n) && n > 0 ? n : undefined });
                }}
                onKeyDown={enterBlur}
              />
            </label>
          </div>
          <label className="campo">
            <span>Texto exato (opcional)</span>
            <input
              type="text"
              placeholder="ex.: DIVISA 5FF"
              defaultValue={c.texto ?? ""}
              onBlur={(e) => gravarCerca({ texto: e.target.value.trim() || undefined })}
              onKeyDown={enterBlur}
            />
          </label>
          <div className="estr-desc" data-testid="cerca-rotulo">
            Na prancha: <strong>{rotuloCerca(c) || "(sem texto)"}</strong>
          </div>
        </div>
      )}

      {linha.estilo === "cerca" && (
        <div className="painel-padrao">
          <div className="painel-sub">Seccionamento e aterramento</div>
          <div className="coord-linha">
            <button
              className={`btn-fonte${marcando === "seccionamento" ? " ativa" : ""}`}
              onClick={() => onMarcar?.(marcando === "seccionamento" ? null : "seccionamento")}
            >
              {marcando === "seccionamento" ? "Clique na cerca… (Esc)" : "+ Seccionamento"}
            </button>
            <button
              className={`btn-fonte${marcando === "aterramento" ? " ativa" : ""}`}
              onClick={() => onMarcar?.(marcando === "aterramento" ? null : "aterramento")}
            >
              {marcando === "aterramento" ? "Clique na cerca… (Esc)" : "+ Aterramento"}
            </button>
          </div>
          {(linha.marcas ?? []).map((m, i) => (
            <div key={m.id} className="rede-linha">
              <span>{m.tipo === "seccionamento" ? "Seccionamento" : "Aterramento"} {i + 1}</span>
              <button className="btn-estai-x" title="Remover" onClick={() => onRemoverMarca?.(m.id)}>✕</button>
            </div>
          ))}
          <div className="estr-desc">O clique é encaixado no ponto mais próximo desta cerca.</div>
        </div>
      )}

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
