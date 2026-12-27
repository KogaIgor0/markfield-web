import type { DadosPadraoEntrada, Ponto } from "../domain/model";
import type { PatchPonto } from "../domain/edicao";
import type { VerificacaoPadrao } from "../domain/padrao";
import type { TabelasDemanda } from "../domain/demanda";
import { InfoCategoria, PainelCargas } from "./PainelCargas";

/**
 * Dados da solicitação / padrão de entrada do cliente.
 * Campos livres + calculadora de carga/demanda/categoria (lista de cargas × tabelas do pacote da concessionária).
 * Os campos continuam editáveis à mão (o cálculo só preenche quando o projetista clica em “Usar”).
 */
export function PainelPadrao({
  ponto,
  verificacao,
  tabelas,
  onEditar,
}: {
  ponto: Ponto;
  verificacao?: VerificacaoPadrao;
  /** Tabelas de demanda/categorias do pacote da concessionária (ausente = sem calculadora). */
  tabelas?: TabelasDemanda;
  onEditar: (patch: PatchPonto) => void;
}) {
  const d: DadosPadraoEntrada = ponto.padrao ?? {};
  const gravar = (parcial: Partial<DadosPadraoEntrada>) => {
    const novo: DadosPadraoEntrada = { ...d, ...parcial };
    // remove chaves vazias para manter o .mkf enxuto
    for (const k of Object.keys(novo) as (keyof DadosPadraoEntrada)[]) {
      if (novo[k] === undefined || novo[k] === "" || (typeof novo[k] === "number" && Number.isNaN(novo[k]))) delete novo[k];
    }
    onEditar({ padrao: Object.keys(novo).length ? novo : undefined });
  };
  const enterBlur = (ev: React.KeyboardEvent) => {
    if (ev.key === "Enter") (ev.target as HTMLElement).blur();
  };
  const texto = (rotulo: string, chave: "solicitacao" | "cliente" | "tensao" | "categoria" | "tipoPadrao", dica?: string) => (
    <label className="campo">
      <span>{rotulo}</span>
      <input
        key={String(d[chave] ?? "")}
        type="text"
        placeholder={dica}
        defaultValue={d[chave] ?? ""}
        onBlur={(e) => gravar({ [chave]: e.target.value.trim() || undefined })}
        onKeyDown={enterBlur}
      />
    </label>
  );
  const numero = (rotulo: string, chave: "cargaInstaladaKw" | "demandaKva" | "disjuntorA") => (
    <label className="campo campo-mini">
      <span>{rotulo}</span>
      <input
        key={String(d[chave] ?? "")}
        type="text"
        inputMode="decimal"
        defaultValue={d[chave] ?? ""}
        onBlur={(e) => {
          const v = e.target.value.trim().replace(",", ".");
          const n = v === "" ? undefined : Number(v);
          gravar({ [chave]: n != null && Number.isFinite(n) ? n : undefined });
        }}
        onKeyDown={enterBlur}
      />
    </label>
  );

  return (
    <div className="painel-padrao">
      <div className="painel-sub">Solicitação / padrão do cliente</div>
      {texto("Protocolo / solicitação", "solicitacao")}
      {texto("Cliente / interessado", "cliente")}
      <div className="coord-linha">
        {texto("Tensão", "tensao", "ex.: 380/220 V")}
        <label className="campo campo-mini">
          <span>Fases</span>
          <select value={d.fases ?? ""} onChange={(e) => gravar({ fases: e.target.value ? (Number(e.target.value) as 1 | 2 | 3) : undefined })}>
            <option value="">—</option>
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3">3</option>
          </select>
        </label>
      </div>
      {texto("Categoria do padrão", "categoria", "conforme a norma")}
      <div className="coord-linha">
        {numero("Carga inst. (kW)", "cargaInstaladaKw")}
        {numero("Demanda (kVA)", "demandaKva")}
        {numero("Disjuntor (A)", "disjuntorA")}
      </div>
      {texto("Tipo do padrão", "tipoPadrao", "poste, mureta, fachada…")}
      <label className="campo">
        <span>Observação</span>
        <input
          type="text"
          defaultValue={ponto.observacao ?? ""}
          onBlur={(e) => onEditar({ observacao: e.target.value.trim() || undefined })}
          onKeyDown={enterBlur}
        />
      </label>

      {tabelas && (
        <>
          <PainelCargas
            key={ponto.id}
            padrao={d}
            tabelas={tabelas}
            onGravarCargas={(cargas) => gravar({ cargas })}
            onAplicar={(parcial) => gravar(parcial)}
          />
          {(() => {
            const cat = tabelas.categorias.find((k) => k.id === d.categoria);
            return cat ? <InfoCategoria cat={cat} /> : null;
          })()}
        </>
      )}

      <div className="painel-sub">Transformador × padrão</div>
      {!verificacao || verificacao.ok === null ? (
        <div className="estr-desc">Sem transformador no projeto para comparar.</div>
      ) : (
        <div
          className="estr-desc"
          style={{ color: verificacao.ok ? "#15803d" : "#b45309", fontWeight: 600 }}
          data-testid="padrao-dist"
        >
          {verificacao.ok ? "✓" : "⚠"} Trafo {verificacao.trafoExistente ? "existente" : "proposto"}
          {verificacao.trafoNumero ? ` P${verificacao.trafoNumero}` : ""} a {verificacao.distanciaM!.toFixed(1)} m
          {" "}(limite {verificacao.limiteM} m){verificacao.ok ? "" : " — acima do limite"}
        </div>
      )}
      <div className="estr-desc">Limite vem do pacote da concessionária — confirmar a cláusula na norma.</div>
    </div>
  );
}
