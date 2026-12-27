import { useState } from "react";
import type { Trecho } from "../domain/model";
import type { PatchTrecho } from "../domain/edicao";
import { VAO_MAXIMO_M, VAO_MINIMO_M } from "../domain/vaos";
import { CABOS, CABOS_NUS, CABOS_NUS_PROJETO, CABO_PADRAO, acharCabo, rotuloCondutor } from "../domain/cabos";

/** Painel do trecho selecionado: classe elétrica, comprimento do vão, observação. */

const CLASSES: { valor: Trecho["classe"]; rotulo: string }[] = [
  { valor: "indefinida", rotulo: "Indefinida" },
  { valor: "primaria", rotulo: "Primária" },
  { valor: "secundaria", rotulo: "Secundária" },
  { valor: "ramal", rotulo: "Ramal" },
];

interface VaoInfo {
  /** Nº de sub-vãos do vão a que este trecho pertence. */
  vaos: number;
  /** Comprimento total do vão (entre as pontas reais), em metros. */
  comprimentoM: number;
  /** Comprimento de cada sub-vão, em metros. */
  subVaoM: number;
}

interface Props {
  trecho: Trecho;
  /** Comprimento deste sub-trecho em metros (quando liga dois postes). */
  comprimentoM?: number | null;
  /** Info do vão inteiro a que o trecho pertence (para o ajuste por vão). */
  vaoInfo?: VaoInfo | null;
  /** Tipo de rede do projeto — editável aqui para comodidade do projetista. */
  tipoRede?: "compacta" | "nua";
  onEditarTipoRede?: (tipoRede: "compacta" | "nua") => void;
  /** +1 adiciona um poste ao vão; -1 remove. */
  onAjustarVao?: (delta: number) => void;
  /** Redivide SÓ este vão para sub-vãos ≤ alvo (m). */
  onRedividirVao?: (alvoM: number) => void;
  onEditar: (patch: PatchTrecho) => void;
  /** Troca o trecho entre rede proposta e existente. */
  onMudarSituacao?: (situacao: "proposta" | "existente") => void;
  onExcluir: () => void;
  onFechar: () => void;
}

export function PainelTrecho({
  trecho,
  comprimentoM,
  vaoInfo,
  tipoRede,
  onEditarTipoRede,
  onAjustarVao,
  onRedividirVao,
  onEditar,
  onMudarSituacao,
  onExcluir,
  onFechar,
}: Props) {
  const longo = comprimentoM != null && comprimentoM > VAO_MAXIMO_M;
  const [alvo, setAlvo] = useState<number>(vaoInfo ? Math.round(vaoInfo.subVaoM) : VAO_MAXIMO_M);


  const seletorSituacao = onMudarSituacao ? (
    <div className="campo">
      <span>Situação da rede</span>
      <div className="toggle-grupo">
        <button
          className={`toggle-btn${trecho.situacao !== "existente" ? " ativo" : ""}`}
          onClick={() => onMudarSituacao("proposta")}
          title="Rede a projetar (entra nos cálculos, materiais e na legenda de rede proposta)"
        >
          Proposta
        </button>
        <button
          className={`toggle-btn${trecho.situacao === "existente" ? " ativo" : ""}`}
          onClick={() => onMudarSituacao("existente")}
          title="Rede que já existe no campo (só representada na prancha)"
        >
          Existente
        </button>
      </div>
    </div>
  ) : null;

  // Rede EXISTENTE: só representa o que há no campo — escolhe tecnologia e condutor.
  if (trecho.situacao === "existente") {
    const tec = trecho.tipoRede ?? tipoRede ?? "compacta";
    const lista = tec === "nua" ? CABOS_NUS : CABOS;
    const valorCabo = lista.some((c) => c.codigo === trecho.tipoCabo) ? trecho.tipoCabo : "";
    return (
      <aside className="painel">
        <div className="painel-topo">
          <strong>Rede existente</strong>
          <button className="painel-x" onClick={onFechar} aria-label="Fechar">
            ×
          </button>
        </div>
        <div className="vao-nota">Só para representar no projeto o que existe no campo.</div>
        {seletorSituacao}

        <div className="campo">
          <span>Tipo de rede</span>
          <div className="toggle-grupo">
            <button
              className={`toggle-btn${tec === "compacta" ? " ativo" : ""}`}
              onClick={() => onEditar({ tipoRede: "compacta", tipoCabo: undefined })}
            >
              Compacta
            </button>
            <button
              className={`toggle-btn${tec === "nua" ? " ativo" : ""}`}
              onClick={() => onEditar({ tipoRede: "nua", tipoCabo: undefined })}
            >
              Rural / nua
            </button>
          </div>
        </div>

        <label className="campo">
          <span>Condutor</span>
          <select value={valorCabo} onChange={(e) => onEditar({ tipoCabo: e.target.value || undefined })}>
            <option value="">(não informado)</option>
            {tec === "nua"
              ? (["CAA", "CAL", "CA"] as const).map((mat) => (
                  <optgroup
                    key={mat}
                    label={mat === "CAA" ? "Alumínio com alma de aço (CAA)" : mat === "CAL" ? "Alumínio liga (CAL)" : "Alumínio (CA) — só existente"}
                  >
                    {lista.filter((c) => c.material === mat).map((c) => (
                      <option key={c.codigo} value={c.codigo}>
                        {c.rotulo}
                      </option>
                    ))}
                  </optgroup>
                ))
              : lista.map((c) => (
                  <option key={c.codigo} value={c.codigo}>
                    {c.rotulo}
                  </option>
                ))}
          </select>
        </label>
        {valorCabo && (
          <div className="vao-nota">
            Aparece na prancha como <strong>{rotuloCondutor(valorCabo, trecho.fases ?? 3)}</strong>
            {acharCabo(valorCabo).nota ? <> · {acharCabo(valorCabo).nota}</> : null}
          </div>
        )}
        <div className="trecho-fases">
          <span className="trecho-fases-label">Fases</span>
          {([1, 2, 3] as const).map((f) => (
            <button
              key={f}
              className={`trecho-fases-btn${(trecho.fases ?? 3) === f ? " ativo" : ""}`}
              onClick={() => onEditar({ fases: f })}
              title={f === 1 ? "Monofásico" : f === 2 ? "Bifásico" : "Trifásico"}
            >
              {f}
            </button>
          ))}
        </div>

        <label className="campo">
          <span>Observação</span>
          <textarea
            rows={2}
            defaultValue={trecho.observacao ?? ""}
            onBlur={(e) => onEditar({ observacao: e.target.value })}
          />
        </label>

        {comprimentoM != null && (
          <div className="painel-vao">
            <div className="rede-linha">
              <span>Comprimento do vão</span>
              <strong>{comprimentoM.toFixed(1)} m</strong>
            </div>
          </div>
        )}

        <button className="btn-excluir" onClick={onExcluir}>
          Excluir trecho
        </button>
      </aside>
    );
  }

  return (
    <aside className="painel">
      <div className="painel-topo">
        <strong>Trecho de rede</strong>
        <button className="painel-x" onClick={onFechar} aria-label="Fechar">
          ×
        </button>
      </div>

      {seletorSituacao}

      {onEditarTipoRede && (
        <div className="campo">
          <span>Tipo de rede</span>
          <div className="toggle-grupo">
            <button
              className={`toggle-btn${(tipoRede ?? "compacta") === "compacta" ? " ativo" : ""}`}
              onClick={() => onEditarTipoRede("compacta")}
              title="Rede Compacta — cabos cobertos (DIS-NOR-013)"
            >
              Compacta
            </button>
            <button
              className={`toggle-btn${tipoRede === "nua" ? " ativo" : ""}`}
              onClick={() => onEditarTipoRede("nua")}
              title="Rede nua — condutores nus (DIS-NOR-018). Rural."
            >
              Rural / nua
            </button>
          </div>
        </div>
      )}

      <label className="campo">
        <span>Classe elétrica</span>
        <select
          value={trecho.classe}
          onChange={(e) => onEditar({ classe: e.target.value as Trecho["classe"] })}
        >
          {CLASSES.map((c) => (
            <option key={c.valor} value={c.valor}>
              {c.rotulo}
            </option>
          ))}
        </select>
      </label>

      <label className="campo">
        <span>Cabo</span>
        <select
          value={tipoRede === "nua" ? (CABOS_NUS_PROJETO.some((c) => c.codigo === trecho.tipoCabo) ? trecho.tipoCabo : "") : (trecho.tipoCabo ?? CABO_PADRAO)}
          onChange={(e) => e.target.value && onEditar({ tipoCabo: e.target.value })}
        >
          {tipoRede === "nua" && !CABOS_NUS_PROJETO.some((c) => c.codigo === trecho.tipoCabo) && (
            <option value="">(escolher o condutor)</option>
          )}
          {(tipoRede === "nua" ? CABOS_NUS_PROJETO : CABOS).map((c) => (
            <option key={c.codigo} value={c.codigo}>
              {c.rotulo}
            </option>
          ))}
        </select>
      </label>
      {!acharCabo(trecho.tipoCabo ?? CABO_PADRAO).tracaoConfirmada && (
        <div className="vao-alerta">
          Tração deste cabo ainda <strong>provisória</strong> — a confirmar na norma (só o A35P está validado).
        </div>
      )}

      <div className="trecho-fases">
        <span className="trecho-fases-label">Fases</span>
        {([1, 2, 3] as const).map((f) => (
          <button
            key={f}
            className={`trecho-fases-btn${(trecho.fases ?? 3) === f ? " ativo" : ""}`}
            onClick={() => onEditar({ fases: f })}
            title={f === 1 ? "Monofásico" : f === 2 ? "Bifásico" : "Trifásico"}
          >
            {f}Ø
          </button>
        ))}
      </div>

      <label className="campo-check">
        <input
          type="checkbox"
          checked={Boolean(trecho.tracaoReduzida)}
          onChange={(e) => onEditar({ tracaoReduzida: e.target.checked })}
        />
        <span>
          Vão de <strong>tração reduzida</strong> (frouxo — transfere o esforço)
        </span>
      </label>
      {trecho.tracaoReduzida && (
        <div className="vao-nota">
          Puxa com ~{acharCabo(trecho.tipoCabo ?? CABO_PADRAO).tracaoReduzidaDaN} daN — a tomada
          não pede estai; o esforço vai para o poste da frente.
        </div>
      )}

      <label className="campo">
        <span>Observação</span>
        <textarea
          rows={2}
          defaultValue={trecho.observacao ?? ""}
          onBlur={(e) => onEditar({ observacao: e.target.value })}
        />
      </label>

      {comprimentoM != null && (
        <div className="painel-vao">
          <div className="rede-linha">
            <span>Comprimento do vão</span>
            <strong>{comprimentoM.toFixed(1)} m</strong>
          </div>
          {longo && (
            <div className="vao-alerta">
              Acima de {VAO_MAXIMO_M} m — divida os vãos (botão “Dividir vãos”).
            </div>
          )}
          {vaoInfo && onAjustarVao && (
            <div className="vao-ajuste">
              <div className="rede-linha">
                <span>Vão dividido em</span>
                <strong>
                  {vaoInfo.vaos}× ~{vaoInfo.subVaoM.toFixed(0)} m
                </strong>
              </div>
              <div className="painel-sub">Redividir só este trecho</div>
              {onRedividirVao && (
                <div className="vao-alvo-linha">
                  <span>Vão alvo</span>
                  <input
                    type="number"
                    className="vao-input"
                    min={VAO_MINIMO_M}
                    max={VAO_MAXIMO_M}
                    step={5}
                    value={alvo}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) {
                        setAlvo(Math.min(VAO_MAXIMO_M, Math.max(VAO_MINIMO_M, Math.round(n))));
                      }
                    }}
                  />
                  <span>m</span>
                  <button className="btn-mini-sec" onClick={() => onRedividirVao(alvo)}>
                    Aplicar
                  </button>
                </div>
              )}
              <div className="vao-ajuste-btns">
                <button
                  className="btn-mini-sec"
                  onClick={() => onAjustarVao(-1)}
                  disabled={vaoInfo.vaos <= 1}
                  title="Um poste a menos neste vão (vãos mais longos)"
                >
                  − poste
                </button>
                <button
                  className="btn-mini-sec"
                  onClick={() => onAjustarVao(1)}
                  title="Um poste a mais neste vão (vãos mais curtos — ex.: interferência no campo)"
                >
                  + poste
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="painel-info">
        {trecho.origem === "web" ? "Criado no Web" : "Do campo"}
        {trecho.caminho && ` · ${trecho.caminho.length} vértices`}
      </div>

      <button className="btn-excluir" onClick={onExcluir}>
        Excluir trecho
      </button>
    </aside>
  );
}
