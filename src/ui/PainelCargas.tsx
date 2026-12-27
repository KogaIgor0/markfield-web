import { useMemo } from "react";
import type { CargasPadrao, DadosPadraoEntrada, ItemCarga, TipoCarga } from "../domain/model";
import { calcularDemanda, enquadrarTodas, parseTensao, type CategoriaPadrao, type Enquadramento, type TabelasDemanda } from "../domain/demanda";
import { novoId } from "../domain/ids";

const ROTULOS: Record<TipoCarga, string> = {
  chuveiro: "Chuveiro elétrico",
  torneira: "Torneira elétrica",
  ferro: "Ferro de passar",
  aquecedorPassagem: "Aquecedor de passagem",
  boiler: "Aquecedor central / boiler",
  secadora: "Máquina de secar roupa",
  lavarRoupas: "Máquina de lavar roupa",
  lavaLouca: "Lava-louças",
  microondas: "Forno micro-ondas",
  fornoEletrico: "Forno elétrico",
  fogaoEletrico: "Fogão elétrico",
  arCondicionado: "Ar-condicionado",
  motor: "Motor",
  equipEspecial: "Equip. especial (solda, raio-X…)",
  bomba: "Bomba / hidromassagem",
  veiculoEletrico: "Recarga de veículo elétrico",
  outro: "Outro aparelho ≥ 1.000 W",
};
const ORDEM: TipoCarga[] = [
  "chuveiro", "torneira", "ferro", "aquecedorPassagem", "boiler", "secadora", "lavarRoupas", "lavaLouca", "microondas",
  "fornoEletrico", "fogaoEletrico", "arCondicionado", "motor", "equipEspecial", "bomba", "veiculoEletrico", "outro",
];

const nf = (x: number, d = 2) => x.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const paraNum = (txt: string): number | undefined => {
  const v = txt.trim().replace(",", ".");
  if (v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const enterBlur = (ev: React.KeyboardEvent) => {
  if (ev.key === "Enter") (ev.target as HTMLElement).blur();
};

/** Lista de cargas do cliente → carga instalada, demanda e categoria (DIS-NOR-030 / pacote da concessionária). */
export function PainelCargas({
  padrao,
  tabelas,
  onGravarCargas,
  onAplicar,
}: {
  padrao: DadosPadraoEntrada;
  tabelas: TabelasDemanda;
  onGravarCargas: (c: CargasPadrao | undefined) => void;
  onAplicar: (parcial: Partial<DadosPadraoEntrada>) => void;
}) {
  const c: CargasPadrao = padrao.cargas ?? {};
  const uso = c.uso ?? "residencial";
  const tensao = parseTensao(padrao.tensao, tabelas.tensaoPadrao);
  const itens = c.itens ?? [];

  const res = useMemo(() => calcularDemanda(c, tabelas), [c, tabelas]);
  const enq = useMemo(() => enquadrarTodas(res, tabelas, tensao, !!c.rural), [res, tabelas, tensao, c.rural]);
  const primeiraViavel = enq.find((e) => e.categoria);

  const gravar = (parcial: Partial<CargasPadrao>) => {
    const novo: CargasPadrao = { ...c, ...parcial };
    for (const k of Object.keys(novo) as (keyof CargasPadrao)[]) {
      const v = novo[k];
      if (v === undefined || v === false || v === "" || (typeof v === "number" && Number.isNaN(v))) delete novo[k];
    }
    onGravarCargas(Object.keys(novo).length ? novo : undefined);
  };
  const setItens = (lista: ItemCarga[]) => gravar({ itens: lista.length ? lista : undefined });
  const editarItem = (id: string, parcial: Partial<ItemCarga>) =>
    setItens(
      itens.map((i) => {
        if (i.id !== id) return i;
        const novo = { ...i, ...parcial };
        for (const k of Object.keys(novo) as (keyof ItemCarga)[]) if (novo[k] === undefined || novo[k] === "") delete novo[k];
        return novo as ItemCarga;
      }),
    );
  const adicionar = (tipo: TipoCarga) => {
    const novo: ItemCarga = { id: novoId("ld"), tipo, qtd: 1 };
    if (tipo === "arCondicionado") novo.btu = 12000;
    if (tipo === "motor") novo.cv = 1;
    setItens([...itens, novo]);
  };

  const numCampo = (rotulo: string, valor: number | undefined, chave: keyof CargasPadrao, dica?: string) => (
    <label className="campo campo-mini">
      <span>{rotulo}</span>
      <input
        type="text"
        inputMode="decimal"
        placeholder={dica}
        defaultValue={valor ?? ""}
        onBlur={(e) => gravar({ [chave]: paraNum(e.target.value) } as Partial<CargasPadrao>)}
        onKeyDown={enterBlur}
      />
    </label>
  );

  const padraoW = (i: ItemCarga): number | undefined => {
    if (i.tipo === "veiculoEletrico") return tabelas.veDefaultW;
    return (tabelas.eletrodomesticosW as Record<string, number>)[i.tipo];
  };

  const aplicar = (e: Enquadramento) => {
    if (!e.categoria) return;
    onAplicar({
      categoria: e.categoria.id,
      fases: e.fases,
      tensao: `${e.tensao} V`,
      cargaInstaladaKw: Math.round(res.cargaInstaladaKw * 100) / 100,
      demandaKva: Math.round(res.demandaKva * 100) / 100,
      disjuntorA: e.categoria.disjuntorA,
    });
  };

  return (
    <div className="painel-cargas" data-testid="painel-cargas">
      <div className="painel-sub">Cálculo de carga e demanda ({tabelas.fonte})</div>

      <label className="campo">
        <span>Uso da unidade</span>
        <select value={uso} onChange={(e) => gravar({ uso: e.target.value as CargasPadrao["uso"] })} data-testid="cargas-uso">
          <option value="residencial">Residencial</option>
          <option value="comercial">Comercial / serviços</option>
          <option value="industrial">Industrial</option>
        </select>
      </label>

      {uso === "residencial" ? (
        <div className="coord-linha">
          {numCampo("Área (m²)", c.areaM2, "areaM2")}
          {numCampo("Cômodos", c.comodos, "comodos", "nº")}
          {numCampo("Tomadas decl.", c.tomadasDeclaradas, "tomadasDeclaradas", "opc.")}
        </div>
      ) : (
        <>
          <label className="campo">
            <span>Ocupação (Tabela 22)</span>
            <select value={c.categoriaT22 ?? (uso === "industrial" ? "industrias" : "bancoLoja")} onChange={(e) => gravar({ categoriaT22: e.target.value })}>
              {Object.entries(tabelas.tabela22).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.rotulo}
                </option>
              ))}
            </select>
          </label>
          <div className="coord-linha">
            {numCampo("Ilum. incand. (W)", c.ilumIncW, "ilumIncW")}
            {numCampo("Ilum. fluor. (W)", c.ilumFluorW, "ilumFluorW")}
            {numCampo("Ilum. LED (W)", c.ilumLedW, "ilumLedW")}
          </div>
          <div className="coord-linha">{numCampo("Tomadas de uso geral (W)", c.tomadasW, "tomadasW")}</div>
        </>
      )}

      <div className="painel-sub">Aparelhos e motores</div>
      {itens.length === 0 && <div className="estr-desc">Nenhuma carga adicionada.</div>}
      {itens.map((i) => (
        <div className="carga-item" key={i.id} data-testid="carga-item">
          <div className="carga-item-topo">
            <span className="carga-nome">{ROTULOS[i.tipo]}</span>
            <button type="button" className="btn-x" title="Remover" aria-label="Remover carga" onClick={() => setItens(itens.filter((x) => x.id !== i.id))}>
              ✕
            </button>
          </div>
          <div className="coord-linha">
            <label className="campo campo-mini">
              <span>Qtd</span>
              <input type="text" inputMode="numeric" defaultValue={i.qtd} onBlur={(e) => editarItem(i.id, { qtd: Math.max(0, Math.floor(paraNum(e.target.value) ?? 0)) })} onKeyDown={enterBlur} />
            </label>
            {i.tipo === "arCondicionado" && (
              <label className="campo campo-mini">
                <span>BTU/h</span>
                <select value={i.btu ?? 12000} onChange={(e) => editarItem(i.id, { btu: Number(e.target.value) })}>
                  {tabelas.condicionadores.map((k) => (
                    <option key={k.btu} value={k.btu}>
                      {k.btu.toLocaleString("pt-BR")}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {i.tipo === "motor" && (
              <>
                <label className="campo campo-mini">
                  <span>cv</span>
                  <input type="text" inputMode="decimal" defaultValue={i.cv ?? ""} onBlur={(e) => editarItem(i.id, { cv: paraNum(e.target.value) })} onKeyDown={enterBlur} />
                </label>
                <label className="campo campo-mini">
                  <span>Fases</span>
                  <select value={i.trifasico ? "3" : "1"} onChange={(e) => editarItem(i.id, { trifasico: e.target.value === "3" || undefined })}>
                    <option value="1">Monof.</option>
                    <option value="3">Trif.</option>
                  </select>
                </label>
              </>
            )}
            {i.tipo !== "arCondicionado" && i.tipo !== "motor" && (
              <label className="campo campo-mini">
                <span>Potência (W)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={padraoW(i) ? `${padraoW(i)} (norma)` : "placa"}
                  defaultValue={i.potW ?? ""}
                  onBlur={(e) => editarItem(i.id, { potW: paraNum(e.target.value) })}
                  onKeyDown={enterBlur}
                />
              </label>
            )}
            {(i.tipo === "equipEspecial" || i.tipo === "veiculoEletrico") && (
              <label className="campo campo-mini">
                <span>FP</span>
                <input type="text" inputMode="decimal" placeholder="1,00" defaultValue={i.fp ?? ""} onBlur={(e) => editarItem(i.id, { fp: paraNum(e.target.value) })} onKeyDown={enterBlur} />
              </label>
            )}
          </div>
          {(i.tipo === "equipEspecial" || i.tipo === "outro" || i.tipo === "motor") && (
            <label className="campo">
              <span>Descrição</span>
              <input type="text" placeholder={i.tipo === "equipEspecial" ? "ex.: máquina de solda a transformador" : ""} defaultValue={i.descricao ?? ""} onBlur={(e) => editarItem(i.id, { descricao: e.target.value.trim() || undefined })} onKeyDown={enterBlur} />
            </label>
          )}
        </div>
      ))}
      <label className="campo">
        <span>Adicionar carga</span>
        <select
          value=""
          data-testid="cargas-add"
          onChange={(e) => {
            if (e.target.value) adicionar(e.target.value as TipoCarga);
          }}
        >
          <option value="">+ escolher…</option>
          {ORDEM.map((t) => (
            <option key={t} value={t}>
              {ROTULOS[t]}
            </option>
          ))}
        </select>
      </label>

      <div className="cargas-opcoes">
        <label>
          <input type="checkbox" checked={!!c.arCentral} onChange={(e) => gravar({ arCentral: e.target.checked })} /> Ar-condicionado central (FD 1,00)
        </label>
        <label>
          <input type="checkbox" checked={!!c.veColetivo} onChange={(e) => gravar({ veColetivo: e.target.checked })} /> Recarga coletiva (FD 1,00)
        </label>
        <label>
          <input type="checkbox" checked={!!c.rural} onChange={(e) => gravar({ rural: e.target.checked })} /> Cliente rural (categorias B0/B3/B4)
        </label>
      </div>

      <div className="painel-sub">Resultado</div>
      <div className="cargas-resumo" data-testid="cargas-resultado">
        <div>
          <span>Carga instalada</span>
          <b data-testid="cargas-kw">{nf(res.cargaInstaladaKw)} kW</b>
        </div>
        <div>
          <span>Demanda</span>
          <b data-testid="cargas-kva">{nf(res.demandaKva)} kVA</b>
        </div>
      </div>

      <div className="estr-desc">Categoria em {tensao} V (mono/bifásica pela carga; trifásica pela demanda):</div>
      {enq.map((e) => (
        <div className={`cargas-enq${e.categoria ? " ok" : ""}${e === primeiraViavel ? " sugerida" : ""}`} key={e.fases} data-testid={`enq-${e.fases}`}>
          <span className="enq-fase">{e.fases === 1 ? "Monofásica" : e.fases === 2 ? "Bifásica" : "Trifásica"}</span>
          {e.categoria ? (
            <>
              <b>
                {e.categoria.id} · {e.categoria.disjuntorA} A
              </b>
              <button type="button" className="btn-mini" onClick={() => aplicar(e)} data-testid={`enq-usar-${e.fases}`}>
                Usar
              </button>
            </>
          ) : (
            <span className="enq-motivo">{e.motivo ?? "—"}</span>
          )}
        </div>
      ))}

      {res.avisos.map((a, k) => (
        <div className={`cargas-aviso ${a.nivel}`} key={k}>
          {a.nivel === "erro" ? "⛔" : a.nivel === "aviso" ? "⚠" : "ℹ"} {a.texto}
        </div>
      ))}

      {res.linhas.length > 0 && (
        <details className="cargas-memoria">
          <summary>Memória de cálculo</summary>
          {res.linhas.map((l, k) => (
            <div className="mem-linha" key={k}>
              <div>
                <b>{l.grupo})</b> {l.descricao}
              </div>
              <div className="mem-num">
                {nf(l.cargaW, 0)} W × FD {nf(l.fd)} ÷ FP {nf(l.fp)} = <b>{nf(l.demandaVA, 0)} VA</b>
              </div>
            </div>
          ))}
          <div className="estr-desc">D = a + b + c + d + e + f + g + h + i + j (item 6.27). Valores das tabelas: pacote {tabelas.fonte}.</div>
        </details>
      )}
    </div>
  );
}

/** Dados do padrão da categoria escolhida (condutores, caixa, eletroduto…), vindos do pacote. */
export function InfoCategoria({ cat }: { cat: CategoriaPadrao }) {
  return (
    <div className="cargas-cat" data-testid="info-categoria">
      <div className="painel-sub">Categoria {cat.id}</div>
      <dl>
        <dt>Disjuntor</dt>
        <dd>{cat.disjuntorA} A</dd>
        <dt>Ramal de conexão (aéreo)</dt>
        <dd>{cat.conexaoAereo}</dd>
        <dt>Ramal de entrada</dt>
        <dd>{cat.entradaEmbutido}</dd>
        {cat.entradaSubterraneo && (
          <>
            <dt>Entrada subterrânea</dt>
            <dd>{cat.entradaSubterraneo}</dd>
          </>
        )}
        <dt>Ramal de distribuição</dt>
        <dd>{cat.distribuicao}</dd>
        <dt>Caixa / medição</dt>
        <dd>
          {cat.caixa} — {cat.medicao}
        </dd>
        <dt>Eletroduto</dt>
        <dd>
          {cat.eletroduto} (aterramento {cat.aterramentoEletroduto})
        </dd>
      </dl>
    </div>
  );
}
