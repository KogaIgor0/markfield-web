import { useState } from "react";
import type { DadosTransformador, EquipamentoPosto, LatLng, Ponto, TipoPonto } from "../domain/model";
import { ehTipoExistente, ehTipoPadrao, ehTipoTrafo, rotuloTipo } from "../domain/model";
import { PainelPadrao } from "./PainelPadrao";
import type { TabelasDemanda } from "../domain/demanda";
import type { VerificacaoPadrao } from "../domain/padrao";
import type { PatchPonto } from "../domain/edicao";
import {
  CHFU_SPECS,
  ELOS_FUSIVEL,
  FASES_OPCOES,
  novoTrafo,
  PARA_RAIO_SPECS,
  POTENCIAS_KVA,
  qtdPorFases,
  sugerirEloFusivel,
} from "../domain/trafo-catalogo";
// Nota: qtdAutoEquip é calculado no App.tsx e passado como prop
import { rotuloPapel, type Papel } from "../domain/rede";
import { type EstruturaAtribuida } from "../domain/estrutura";
import {
  CATALOGO_ESTRUTURAS,
  CODIGOS_ESTRUTURA,
  SUFIXOS_ESTRUTURA,
  comporEstrutura,
  separarEstrutura,
} from "../domain/estruturas-catalogo";
import { normalizarAzimute, type EsforcoPoste } from "../domain/esforco";
import {
  acharPoste,
  alturasDe,
  cargasDe,
  CATALOGO_POSTES,
  POSTE_PADRAO,
  type SecaoPoste,
} from "../domain/postes-catalogo";
import type { EstaiPonto } from "../domain/model";
import { novoId } from "../domain/ids";
import { deUtm, formatarUtm, paraUtm } from "../geo/utm";

/**
 * Painel do ponto selecionado (Fase 2). Edita tipo, número e observação, e a
 * COORDENADA de forma exata — em lat/lng ou em UTM SIRGAS 2000 (o projetista
 * costuma ter a coordenada em UTM). Os campos comitam ao sair (blur)/Enter.
 */

const TIPOS: { valor: TipoPonto; rotulo: string }[] = [
  { valor: "postePropostoo", rotulo: "Poste circular proposto" },
  { valor: "generico", rotulo: "Genérico" },
  { valor: "transformador", rotulo: "Transformador proposto" },
  { valor: "posteDuploTProposto", rotulo: "Poste duplo T proposto" },
  { valor: "chaveFusivelProposta", rotulo: "Chave fusível proposta" },
  { valor: "posteCircularExistente", rotulo: "Poste circular existente" },
  { valor: "posteDuploTExistente", rotulo: "Poste duplo T existente" },
  { valor: "posteMadeira", rotulo: "Poste de madeira" },
  { valor: "transformadorExistente", rotulo: "Transformador existente" },
  { valor: "chaveFusivelExistente", rotulo: "Chave fusível existente" },
  { valor: "padraoEntrada", rotulo: "Padrão de entrada" },
  { valor: "outro", rotulo: "Outro" },
];

interface Props {
  ponto: Ponto;
  /** Papel na rede (B1), quando modelado. */
  papel?: Papel;
  deflexaoGraus?: number;
  /** Estrutura da norma (B3), quando modelada. */
  estrutura?: EstruturaAtribuida;
  /** Esforço + estai (B4), quando modelado. */
  esforco?: EsforcoPoste;
  /** Ponto de campo (GPS): coordenada protegida contra alteração acidental. */
  travado?: boolean;
  /** Ponto de campo com a coordenada temporariamente liberada (após confirmar). */
  destravado?: boolean;
  /** Padrão de entrada: distância ao trafo mais próximo × limite do pacote. */
  verificacaoPadrao?: VerificacaoPadrao;
  /** Tabelas de demanda do pacote (calculadora do padrão de entrada). */
  tabelasDemanda?: TabelasDemanda;
  /** Este ponto está no modo "mover" (arraste habilitado no mapa). */
  movendo?: boolean;
  onEditar: (patch: PatchPonto) => void;
  onMover: (wgs84: LatLng) => void;
  /** Liga/desliga o modo mover deste ponto (arraste deliberado no mapa). */
  onMoverNoMapa: () => void;
  /** Libera a coordenada de um ponto de campo (já confirmado pelo usuário). */
  onDestravar: () => void;
  onDefinirFonte: () => void;
  onExcluir: () => void;
  onFechar: () => void;
  /** Quantidade automática de equipamentos derivada da rede (3=primária, 1=demais). */
  qtdAutoEquip?: number;
}

function numeroValido(s: string): number | null {
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function PainelPonto({
  ponto,
  papel,
  deflexaoGraus,
  estrutura,
  esforco,
  travado,
  destravado,
  movendo,
  verificacaoPadrao,
  tabelasDemanda,
  onEditar,
  onMover,
  onMoverNoMapa,
  onDestravar,
  onDefinirFonte,
  onExcluir,
  onFechar,
  qtdAutoEquip = 1,
}: Props) {
  const utm = paraUtm(ponto.wgs84);
  // Rede existente: painel enxuto (descrição, posição do texto, coordenada) — não é projetada.
  const existente = ehTipoExistente(ponto.tipo);
  // Padrão de entrada do cliente: sem número, sem rede, sem equipamentos (só dados da solicitação).
  const padrao = ehTipoPadrao(ponto.tipo);
  // Coordenada bloqueada = ponto de campo ainda travado. Enquanto bloqueada,
  // não dá pra digitar coordenada nem entrar no modo mover.
  const bloqueado = Boolean(travado && !destravado);
  const [confirmando, setConfirmando] = useState(false);
  const [outroCE, setOutroCE] = useState(false);
  // Buffers locais para os campos de coordenada (comitam no blur).
  const [lat, setLat] = useState(String(ponto.wgs84.lat));
  const [lng, setLng] = useState(String(ponto.wgs84.lng));
  const [easting, setEasting] = useState(utm.easting.toFixed(3));
  const [northing, setNorthing] = useState(utm.northing.toFixed(3));

  const comitarLatLng = () => {
    const la = numeroValido(lat);
    const lo = numeroValido(lng);
    if (la != null && lo != null && (la !== ponto.wgs84.lat || lo !== ponto.wgs84.lng)) {
      onMover({ lat: la, lng: lo });
    }
  };

  const comitarUtm = () => {
    const e = numeroValido(easting);
    const n = numeroValido(northing);
    if (e != null && n != null && (e !== utm.easting || n !== utm.northing)) {
      onMover(deUtm({ ...utm, easting: e, northing: n }));
    }
  };

  const enterBlur = (ev: React.KeyboardEvent) => {
    if (ev.key === "Enter") (ev.target as HTMLElement).blur();
  };

  // Estais (E-01): lista editável. Gravar `estais` migra e limpa os campos legados.
  const estaisPonto = (): EstaiPonto[] =>
    existente
      ? (ponto.estais ?? []).map((e) => ({ ...e }))
      : (esforco?.estais ?? []).map((e) => ({ id: e.id, azimuteGraus: e.azimuteGraus, auto: e.auto }));
  const gravarEstais = (lista: EstaiPonto[]) =>
    onEditar({ estais: lista, estaiInstalado: undefined, estaiAzimuteManual: undefined });
  const adicionarEstai = () =>
    gravarEstais([
      ...estaisPonto(),
      { id: novoId("es"), azimuteGraus: esforco?.sugestaoAzimute ?? 0, auto: true },
    ]);
  const removerEstai = (id: string) => gravarEstais(estaisPonto().filter((e) => e.id !== id));
  const girarEstaiPara = (id: string, az: number) =>
    gravarEstais(
      estaisPonto().map((e) => (e.id === id ? { ...e, azimuteGraus: normalizarAzimute(az), auto: false } : e)),
    );

  return (
    <aside className="painel">
      <div className="painel-topo">
        <strong>{existente || padrao ? rotuloTipo(ponto.tipo) : ponto.numero ? `Ponto P${ponto.numero}` : "Ponto"}</strong>
        <button className="painel-x" onClick={onFechar} aria-label="Fechar">
          ×
        </button>
      </div>

      <label className="campo">
        <span>Tipo</span>
        <select value={ponto.tipo} onChange={(e) => onEditar({ tipo: e.target.value as TipoPonto })}>
          {TIPOS.map((t) => (
            <option key={t.valor} value={t.valor}>
              {t.rotulo}
            </option>
          ))}
        </select>
      </label>

      {!existente && !padrao && (
      <label className="campo">
        <span>Número</span>
        <input
          type="text"
          defaultValue={ponto.numero ?? ""}
          onBlur={(e) => onEditar({ numero: e.target.value })}
          onKeyDown={enterBlur}
        />
      </label>
      )}

      {/* ── Operação: observação / retirada / reinstalação (DIS-NOR-012) ── */}
      {!padrao && (<>
      <div className="painel-operacao">
        <div className="painel-sub">Operação</div>

        {ehTipoExistente(ponto.tipo) && (
          <div className="campo">
            <span>
              Posição do texto <em className="op-dica">(ao lado do símbolo — automática por padrão)</em>
            </span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <select
                value={ponto.balaoPos === undefined ? "auto" : String(ponto.balaoPos)}
                onChange={(e) =>
                  onEditar({ balaoPos: e.target.value === "auto" ? undefined : Number(e.target.value) })
                }
              >
                <option value="auto">Automática</option>
                <option value="0">Cima · direita</option>
                <option value="1">Cima · esquerda</option>
                <option value="2">Baixo · direita</option>
                <option value="3">Baixo · esquerda</option>
              </select>
              <select
                value={String(ponto.balaoDist ?? 0)}
                onChange={(e) => onEditar({ balaoDist: Number(e.target.value) })}
              >
                <option value="0">Perto</option>
                <option value="1">Médio</option>
                <option value="2">Longe</option>
              </select>
            </div>
          </div>
        )}

        <label className="campo">
          <span>Observação <em className="op-dica">{existente ? "(texto ao lado do símbolo)" : "(acima do balão, texto livre)"}</em></span>
          <textarea
            rows={2}
            defaultValue={ponto.observacao ?? ""}
            onBlur={(e) => onEditar({ observacao: e.target.value || undefined })}
          />
        </label>

        {!existente && (
          <>
        <label className="campo">
          <span>
            Retirada{" "}
            <em className="op-dica">
              (acima do balão, riscado — ex.: 11300DT - M1)
            </em>
          </span>
          <input
            type="text"
            defaultValue={ponto.retirada ?? ""}
            placeholder="ex.: 11300DT - M1"
            onBlur={(e) => onEditar({ retirada: e.target.value.trim() || undefined })}
            onKeyDown={enterBlur}
          />
        </label>

        <label className="campo">
          <span>
            Reinstalação{" "}
            <em className="op-dica">
              (dentro do balão, abaixo da linha — ex.: ESTAI)
            </em>
          </span>
          <input
            type="text"
            defaultValue={ponto.reinstalacao ?? ""}
            placeholder="ex.: ESTAI ou CHFU15 - 3 LÂMINAS"
            onBlur={(e) => onEditar({ reinstalacao: e.target.value.trim() || undefined })}
            onKeyDown={enterBlur}
          />
        </label>
          </>
        )}
      </div>

      </>)}

      <div className="painel-coord">
        <div className="painel-sub">Coordenada</div>
        <div className="coord-linha">
          <label className="campo campo-mini">
            <span>Latitude</span>
            <input
              value={lat}
              disabled={bloqueado}
              onChange={(e) => setLat(e.target.value)}
              onBlur={comitarLatLng}
              onKeyDown={enterBlur}
            />
          </label>
          <label className="campo campo-mini">
            <span>Longitude</span>
            <input
              value={lng}
              disabled={bloqueado}
              onChange={(e) => setLng(e.target.value)}
              onBlur={comitarLatLng}
              onKeyDown={enterBlur}
            />
          </label>
        </div>
        <div className="coord-linha">
          <label className="campo campo-mini">
            <span>UTM E</span>
            <input
              value={easting}
              disabled={bloqueado}
              onChange={(e) => setEasting(e.target.value)}
              onBlur={comitarUtm}
              onKeyDown={enterBlur}
            />
          </label>
          <label className="campo campo-mini">
            <span>UTM N</span>
            <input
              value={northing}
              disabled={bloqueado}
              onChange={(e) => setNorthing(e.target.value)}
              onBlur={comitarUtm}
              onKeyDown={enterBlur}
            />
          </label>
        </div>
        <div className="painel-utm">{formatarUtm(utm)} · SIRGAS 2000</div>

        <div className="painel-mover">
          {bloqueado ? (
            confirmando ? (
              <div className="trava-confirm">
                <span>Alterar um ponto medido em campo (GPS)?</span>
                <div className="trava-acoes">
                  <button
                    className="btn-destravar"
                    onClick={() => {
                      setConfirmando(false);
                      onDestravar();
                    }}
                  >
                    Sim, destravar
                  </button>
                  <button className="btn-mini-sec" onClick={() => setConfirmando(false)}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="trava-nota">🔒 Ponto de campo — coordenada protegida.</div>
                <button className="btn-destravar" onClick={() => setConfirmando(true)}>
                  Destravar coordenada
                </button>
              </>
            )
          ) : (
            <>
              {travado && destravado && (
                <div className="trava-nota destravado">🔓 Destravado — corrija com cuidado.</div>
              )}
              <button
                className={`btn-mover${movendo ? " ativo" : ""}`}
                onClick={onMoverNoMapa}
              >
                {movendo ? "✓ Movendo — arraste no mapa (Esc)" : "Mover no mapa"}
              </button>
            </>
          )}
        </div>
      </div>

      {padrao && <PainelPadrao ponto={ponto} verificacao={verificacaoPadrao} tabelas={tabelasDemanda} onEditar={onEditar} />}

      {!existente && !padrao && (
        <>
      <div className="painel-rede">
        <div className="painel-sub">Rede</div>
        <div className="rede-linha">
          <span>Papel</span>
          <strong>{papel ? rotuloPapel(papel) : "—"}</strong>
        </div>
        {deflexaoGraus != null && (
          <div className="rede-linha">
            <span>Deflexão</span>
            <strong>{deflexaoGraus.toFixed(1)}°</strong>
          </div>
        )}
        {estrutura && (
          <div className="rede-linha">
            <span>Estrutura</span>
            <strong className={estrutura.confianca === "revisar" ? "estr-revisar" : "estr-ok"}>
              {estrutura.codigo || "—"}
              {estrutura.confianca === "revisar" && estrutura.codigo ? " ⚠︎" : ""}
            </strong>
          </div>
        )}
        {estrutura && (
          <div className="estr-desc">
            {estrutura.descricao}
            {estrutura.motivo ? ` — ${estrutura.motivo}` : ""}
          </div>
        )}
        {papel && (
          <div className="estr-override">
            {(() => {
              const manual = ponto.estruturaManual?.trim();
              const { base, sufixo } = separarEstrutura(manual ?? "");
              const baseConhecida = base ? (CODIGOS_ESTRUTURA as string[]).includes(base) : false;
              const mostrarOutro = outroCE || Boolean(manual && !baseConhecida);
              const valorBase = mostrarOutro ? "__outro__" : baseConhecida ? base : "";
              return (
                <div className="coord-linha">
                  <label className="campo campo-mini">
                    <span>Estrutura (manual)</span>
                    <select
                      value={valorBase}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === "__outro__") {
                          setOutroCE(true);
                        } else if (v === "") {
                          setOutroCE(false);
                          onEditar({ estruturaManual: undefined });
                        } else {
                          setOutroCE(false);
                          onEditar({ estruturaManual: comporEstrutura(v, sufixo) });
                        }
                      }}
                    >
                      <option value="">Automático (norma)</option>
                      {CATALOGO_ESTRUTURAS.map((c) => (
                        <option key={c.codigo} value={c.codigo}>
                          {c.rotulo}
                        </option>
                      ))}
                      <option value="__outro__">Outro…</option>
                    </select>
                  </label>
                  {baseConhecida && !mostrarOutro && (
                    <label className="campo campo-mini">
                      <span>Equipamento</span>
                      <select
                        value={sufixo}
                        onChange={(e) => onEditar({ estruturaManual: comporEstrutura(base, e.target.value) })}
                      >
                        <option value="">— nenhum —</option>
                        {SUFIXOS_ESTRUTURA.map((s) => (
                          <option key={s.sufixo} value={s.sufixo}>
                            {s.sufixo} — {s.rotulo}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {mostrarOutro && (
                    <label className="campo campo-mini">
                      <span>Código</span>
                      <input
                        type="text"
                        defaultValue={manual ?? ""}
                        placeholder="ex.: CE4 CF"
                        onBlur={(e) =>
                          onEditar({ estruturaManual: e.target.value.trim() || undefined })
                        }
                        onKeyDown={enterBlur}
                      />
                    </label>
                  )}
                </div>
              );
            })()}
          </div>
        )}
        {esforco && esforco.vaos > 0 && (
          <>
            <div className="rede-linha">
              <span>Esforço</span>
              <strong className={esforco.precisaEstai ? "estr-revisar" : "estr-ok"}>
                {esforco.esforcoDaN.toFixed(0)} daN
              </strong>
            </div>
            {(() => {
              const atual =
                acharPoste(ponto.posteTipo) ??
                CATALOGO_POSTES.find(
                  (p) => p.secao === "circular" && p.alturaM === 11 && p.cargaDaN === ponto.capacidadeDaN,
                ) ??
                acharPoste(POSTE_PADRAO)!;
              const definido = Boolean(acharPoste(ponto.posteTipo));
              const alturas = alturasDe(atual.secao);
              const cargas = cargasDe(atual.secao, atual.alturaM);
              const acha = (s: SecaoPoste, a: number, c: number) =>
                CATALOGO_POSTES.find((p) => p.secao === s && p.alturaM === a && p.cargaDaN === c) ??
                CATALOGO_POSTES.find((p) => p.secao === s && p.alturaM === a);
              const setTipo = (s: SecaoPoste, a: number, c: number) => {
                const t = acha(s, a, c);
                if (t) onEditar({ posteTipo: t.codigo });
              };
              const sug = esforco.posteSugerido ? acharPoste(esforco.posteSugerido) : undefined;
              const mostrarSug = sug && sug.codigo !== atual.codigo;
              return (
                <div className="poste-bloco">
                  <div className="rede-linha">
                    <span>Poste{!definido && <em className="poste-nao"> (padrão)</em>}</span>
                    <strong>{atual.alturaM}/{atual.cargaDaN}</strong>
                  </div>
                  <div className="poste-sels">
                    <label className="campo campo-mini">
                      <span>Seção</span>
                      <select
                        value={atual.secao}
                        onChange={(e) => setTipo(e.target.value as SecaoPoste, atual.alturaM, atual.cargaDaN)}
                      >
                        <option value="circular">Circular</option>
                        <option value="duploT">Duplo T</option>
                      </select>
                    </label>
                    <label className="campo campo-mini">
                      <span>Altura</span>
                      <select
                        value={atual.alturaM}
                        onChange={(e) => setTipo(atual.secao, Number(e.target.value), atual.cargaDaN)}
                      >
                        {alturas.map((a) => (
                          <option key={a} value={a}>{a} m</option>
                        ))}
                      </select>
                    </label>
                    <label className="campo campo-mini">
                      <span>Carga</span>
                      <select
                        value={atual.cargaDaN}
                        onChange={(e) => setTipo(atual.secao, atual.alturaM, Number(e.target.value))}
                      >
                        {cargas.map((c) => (
                          <option key={c} value={c}>{c} daN</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {mostrarSug && (
                    <div className="poste-sug">
                      <span>
                        Sugerido p/ o esforço: <strong>{sug!.alturaM}/{sug!.cargaDaN}</strong>
                        {!esforco.posteSugeridoAguenta && " (nem o maior de 11 m aguenta — suba a altura ou use estai)"}
                      </span>
                      <button
                        className="btn-mini"
                        onClick={() => onEditar({ posteTipo: sug!.codigo })}
                      >
                        Usar
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
            {!esforco.precisaEstai && esforco.estais.length === 0 && (
              <div className="estai-linha">Sem estai — esforço dentro da capacidade.</div>
            )}
            {esforco.pendente && (
              <div className="estai-linha ativo">
                ⚡ Precisa de estai ({esforco.esforcoDaN.toFixed(0)} &gt; {esforco.capacidadeDaN} daN)
              </div>
            )}
            {esforco.precisaEstai && esforco.estais.length > 0 && (
              <div className="estai-linha resolvido">
                ✓ {esforco.estais.length} estai{esforco.estais.length > 1 ? "s" : ""} — pendência resolvida.
              </div>
            )}
            {esforco.estais.map((e, i) => (
              <div key={e.id} className="estai-girar">
                <div className="estai-girar-topo">
                  <span>Estai {i + 1}</span>
                  <strong>
                    {Math.round(e.azimuteGraus)}°{" "}
                    <span className="estai-girar-modo">{e.auto ? "sugerido" : "girado"}</span>
                  </strong>
                </div>
                <div className="estai-girar-ctrl">
                  <button
                    className="btn-gira"
                    title="Girar 5° (anti-horário)"
                    onClick={() => girarEstaiPara(e.id, e.azimuteGraus - 5)}
                  >
                    ↺
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    step={1}
                    value={Math.round(e.azimuteGraus)}
                    onChange={(ev) => girarEstaiPara(e.id, Number(ev.target.value))}
                  />
                  <button
                    className="btn-gira"
                    title="Girar 5° (horário)"
                    onClick={() => girarEstaiPara(e.id, e.azimuteGraus + 5)}
                  >
                    ↻
                  </button>
                  <button className="btn-estai-x" title="Remover este estai" onClick={() => removerEstai(e.id)}>
                    ✕
                  </button>
                </div>
              </div>
            ))}
            {(esforco.precisaEstai || esforco.estais.length > 0) && (
              <button className="btn-estai" onClick={adicionarEstai}>
                + Adicionar estai{esforco.estais.length > 0 ? " (outro)" : ""}
              </button>
            )}
            <div className="estr-desc">Tração de projeto provisória (DIS-NOR-013) — a confirmar.</div>
          </>
        )}
        <button
          className={`btn-fonte${ponto.ehFonte ? " ativa" : ""}`}
          onClick={onDefinirFonte}
        >
          {ponto.ehFonte ? "✓ É a fonte da rede" : "Marcar como fonte"}
        </button>
        <label className="estribo-toggle">
          <input
            type="checkbox"
            checked={ponto.estriboEspera ?? false}
            onChange={(e) =>
              onEditar({ estriboEspera: e.target.checked || undefined })
            }
          />
          Estribo de espera (ferragem neste poste)
        </label>
      </div>

      {/* Seção EQUIPAMENTOS — transformador: painel completo */}
      {!padrao && ehTipoTrafo(ponto.tipo) && (
        <PainelEquipamentosTrafo trafo={ponto.trafo} onEditar={onEditar} />
      )}

      {/* Seção EQUIPAMENTOS — demais tipos: PR + CHFU + aterramento */}
      {!padrao && !ehTipoTrafo(ponto.tipo) && (
        <PainelEquipamentosPoste
          eq={ponto.equipamentos}
          qtdAuto={qtdAutoEquip}
          onEditar={(eq) => onEditar({ equipamentos: eq })}
        />
      )}

        </>
      )}

      {/* Rede EXISTENTE: só o que há no campo (representação) — sem estrutura, esforço, sugestão de poste ou quantitativo. */}
      {existente && ponto.tipo !== "chaveFusivelExistente" && (
        <>
          <PainelEquipamentosExistente
            eq={ponto.equipamentos ?? (ehTipoTrafo(ponto.tipo) && ponto.trafo
              ? { paraRaio: ponto.trafo.paraRaio, paraRaioSpec: ponto.trafo.paraRaioSpec, chaveFusivel: ponto.trafo.chaveFusivel, chaveFusivelSpec: ponto.trafo.chaveFusivelSpec, aterramento: ponto.trafo.aterramento }
              : undefined)}
            onEditar={(eq) => onEditar({ equipamentos: eq })}
          />
          <div className="painel-trafo">
            <div className="painel-sub">Estais existentes</div>
            {(ponto.estais ?? []).map((e, i) => (
              <div key={e.id} className="estai-girar">
                <div className="estai-girar-topo">
                  <span>Estai {i + 1}</span>
                  <strong>{Math.round(e.azimuteGraus)}°</strong>
                </div>
                <div className="estai-girar-ctrl">
                  <button className="btn-gira" title="Girar 5° (anti-horário)" onClick={() => girarEstaiPara(e.id, e.azimuteGraus - 5)}>↺</button>
                  <input
                    type="range" min={0} max={359} step={1}
                    value={Math.round(e.azimuteGraus)}
                    onChange={(ev) => girarEstaiPara(e.id, Number(ev.target.value))}
                  />
                  <button className="btn-gira" title="Girar 5° (horário)" onClick={() => girarEstaiPara(e.id, e.azimuteGraus + 5)}>↻</button>
                  <button className="btn-estai-x" title="Remover este estai" onClick={() => removerEstai(e.id)}>✕</button>
                </div>
              </div>
            ))}
            <button className="btn-estai" onClick={adicionarEstai}>
              + Adicionar estai existente{(ponto.estais ?? []).length > 0 ? " (outro)" : ""}
            </button>
            <div className="estr-desc">Só representação: linha contínua na prancha, fora do quantitativo.</div>
          </div>
        </>
      )}

      <div className="painel-info">
        {ponto.origem === "web" ? "Criado no Web" : "Do campo"}
        {ponto.precisaoM != null && ` · precisão ${ponto.precisaoM} m`}
        {ponto.fonteCoordenada && ` · ${ponto.fonteCoordenada}`}
      </div>

      <button className="btn-excluir" onClick={onExcluir}>
        Excluir ponto
      </button>
    </aside>
  );
}

// --------------------------------------------------------------------------
// Sub-componente: equipamentos EXISTENTES (poste/trafo existente) — só o que há no campo
// --------------------------------------------------------------------------

function PainelEquipamentosExistente({
  eq,
  onEditar,
}: {
  eq: EquipamentoPosto | undefined;
  onEditar: (eq: EquipamentoPosto | undefined) => void;
}) {
  const patch = (delta: Partial<EquipamentoPosto>) => {
    const next = { ...eq, ...delta };
    onEditar(next.paraRaio || next.chaveFusivel || next.aterramento ? next : undefined);
  };
  return (
    <div className="painel-trafo">
      <div className="painel-sub">Equipamentos existentes</div>
      <div className="trafo-equip-linha">
        <label className="trafo-toggle trafo-toggle-inline">
          <input
            type="checkbox"
            checked={eq?.chaveFusivel ?? false}
            onChange={(e) =>
              patch({ chaveFusivel: e.target.checked, chaveFusivelSpec: e.target.checked ? (eq?.chaveFusivelSpec ?? "15K") : undefined })
            }
          />
          <span>Chave fusível</span>
        </label>
        {eq?.chaveFusivel && (
          <select className="trafo-spec-sel" value={eq.chaveFusivelSpec ?? "15K"} onChange={(e) => patch({ chaveFusivelSpec: e.target.value })}>
            {CHFU_SPECS.map((s) => (
              <option key={s} value={s}>CHFU{s}</option>
            ))}
          </select>
        )}
      </div>
      <div className="trafo-equip-linha">
        <label className="trafo-toggle trafo-toggle-inline">
          <input
            type="checkbox"
            checked={eq?.paraRaio ?? false}
            onChange={(e) =>
              patch({ paraRaio: e.target.checked, paraRaioSpec: e.target.checked ? (eq?.paraRaioSpec ?? "12K") : undefined })
            }
          />
          <span>Para-raios</span>
        </label>
        {eq?.paraRaio && (
          <select className="trafo-spec-sel" value={eq.paraRaioSpec ?? "12K"} onChange={(e) => patch({ paraRaioSpec: e.target.value })}>
            {PARA_RAIO_SPECS.map((s) => (
              <option key={s} value={s}>PR{s}</option>
            ))}
          </select>
        )}
      </div>
      <div className="trafo-equip-linha">
        <label className="trafo-toggle trafo-toggle-inline">
          <input type="checkbox" checked={eq?.aterramento ?? false} onChange={(e) => patch({ aterramento: e.target.checked })} />
          <span>Aterramento</span>
        </label>
      </div>
      <div className="estr-desc">O símbolo do para-raios já inclui o aterramento; só o aterramento (ex.: cordoalha) desenha o símbolo à parte. Arraste a ponta da linha na prancha para reposicionar.</div>
    </div>
  );
}

// --------------------------------------------------------------------------
// Sub-componente: equipamentos simples (non-trafo) — PR, CHFU, aterramento
// --------------------------------------------------------------------------

interface PropsEqPoste {
  eq: EquipamentoPosto | undefined;
  qtdAuto: number;
  onEditar: (eq: EquipamentoPosto | undefined) => void;
}

function PainelEquipamentosPoste({ eq, qtdAuto, onEditar }: PropsEqPoste) {
  /** Aplica um patch parcial e limpa o campo inteiro quando tudo for false/vazio. */
  const patch = (delta: Partial<EquipamentoPosto>) => {
    const next = { ...eq, ...delta };
    const algum = next.paraRaio || next.chaveFusivel || next.aterramento;
    onEditar(algum ? next : undefined);
  };

  // Quantidades efetivas independentes por tipo de equipamento
  const qtdPrEfetiva = eq?.qtdParaRaio ?? qtdAuto;
  const isPrManual = eq?.qtdParaRaio !== undefined;
  const qtdChEfetiva = eq?.qtdChaveFusivel ?? qtdAuto;
  const isChManual = eq?.qtdChaveFusivel !== undefined;

  return (
    <div className="painel-trafo">
      <div className="painel-sub">Equipamentos</div>

      {/* Para-raio — default PR12K */}
      <div className="trafo-equip-linha">
        <label className="trafo-toggle trafo-toggle-inline">
          <input
            type="checkbox"
            checked={eq?.paraRaio ?? false}
            onChange={(e) =>
              patch({
                paraRaio: e.target.checked,
                paraRaioSpec: e.target.checked ? (eq?.paraRaioSpec ?? "12K") : undefined,
              })
            }
          />
          <span>Para-raio<em className="trafo-qtd"> {qtdPrEfetiva}×</em></span>
        </label>
        {eq?.paraRaio && (
          <>
            <select
              className="trafo-spec-sel"
              value={eq.paraRaioSpec ?? "12K"}
              onChange={(e) => patch({ paraRaioSpec: e.target.value })}
              title="Especificação do para-raio"
            >
              {PARA_RAIO_SPECS.map((s) => (
                <option key={s} value={s}>PR{s}</option>
              ))}
            </select>
            {isPrManual ? (
              <>
                <select
                  className="trafo-spec-sel"
                  value={qtdPrEfetiva}
                  onChange={(e) => patch({ qtdParaRaio: Number(e.target.value) })}
                  title="Quantidade de para-raios"
                >
                  <option value={1}>1×</option>
                  <option value={2}>2×</option>
                  <option value={3}>3×</option>
                </select>
                <button
                  className="btn-mini-sec"
                  style={{ marginLeft: "2px" }}
                  onClick={() => patch({ qtdParaRaio: undefined })}
                  title="Voltar para automático"
                >Auto</button>
              </>
            ) : (
              <button
                className="btn-mini-sec"
                style={{ marginLeft: "2px" }}
                onClick={() => patch({ qtdParaRaio: qtdAuto })}
                title="Definir quantidade manualmente"
              >Manual</button>
            )}
          </>
        )}
      </div>

      {/* Chave fusível — default CHFU15K */}
      <div className="trafo-equip-linha">
        <label className="trafo-toggle trafo-toggle-inline">
          <input
            type="checkbox"
            checked={eq?.chaveFusivel ?? false}
            onChange={(e) =>
              patch({
                chaveFusivel: e.target.checked,
                chaveFusivelSpec: e.target.checked ? (eq?.chaveFusivelSpec ?? "15K") : undefined,
                eloFusivel: e.target.checked ? eq?.eloFusivel : undefined,
              })
            }
          />
          <span>Chave fusível<em className="trafo-qtd"> {qtdChEfetiva}×</em></span>
        </label>
        {eq?.chaveFusivel && (
          <>
            <select
              className="trafo-spec-sel"
              value={eq.chaveFusivelSpec ?? "15K"}
              onChange={(e) => patch({ chaveFusivelSpec: e.target.value })}
              title="Especificação da chave fusível"
            >
              {CHFU_SPECS.map((s) => (
                <option key={s} value={s}>CHFU{s}</option>
              ))}
            </select>
            {isChManual ? (
              <>
                <select
                  className="trafo-spec-sel"
                  value={qtdChEfetiva}
                  onChange={(e) => patch({ qtdChaveFusivel: Number(e.target.value) })}
                  title="Quantidade de chaves fusíveis"
                >
                  <option value={1}>1×</option>
                  <option value={2}>2×</option>
                  <option value={3}>3×</option>
                </select>
                <button
                  className="btn-mini-sec"
                  style={{ marginLeft: "2px" }}
                  onClick={() => patch({ qtdChaveFusivel: undefined })}
                  title="Voltar para automático"
                >Auto</button>
              </>
            ) : (
              <button
                className="btn-mini-sec"
                style={{ marginLeft: "2px" }}
                onClick={() => patch({ qtdChaveFusivel: qtdAuto })}
                title="Definir quantidade manualmente"
              >Manual</button>
            )}
          </>
        )}
      </div>

      {/* Elo fusível — campo separado, visível quando chave marcada */}
      {eq?.chaveFusivel && (
        <label className="campo campo-mini" style={{ marginLeft: "20px" }}>
          <span>Elo fusível</span>
          <select
            value={eq.eloFusivel ?? ""}
            onChange={(e) => patch({ eloFusivel: e.target.value || undefined })}
          >
            <option value="">— sem elo —</option>
            {ELOS_FUSIVEL.map((e) => (
              <option key={e} value={e}>ELO{e}</option>
            ))}
          </select>
        </label>
      )}

      {/* Aterramento */}
      <label className="trafo-toggle">
        <input
          type="checkbox"
          checked={eq?.aterramento ?? false}
          onChange={(e) => patch({ aterramento: e.target.checked })}
        />
        Aterramento
      </label>

    </div>
  );
}

// --------------------------------------------------------------------------
// Sub-componente: painel de equipamentos do transformador
// --------------------------------------------------------------------------

interface PropsTrafo {
  trafo: DadosTransformador | undefined;
  onEditar: (patch: PatchPonto) => void;
}

/**
 * Painel de equipamentos do transformador (E-06).
 * Ordem de exibição (de cima para baixo, como na estrutura física):
 *   estrutura primária (já na seção Rede acima) →
 *   chaves fusíveis → para-raio → aterramento →
 *   transformador (fases + kVA) → elo fusível →
 *   estrutura secundária → iluminação pública → compartilhamento.
 */
function PainelEquipamentosTrafo({ trafo, onEditar }: PropsTrafo) {
  // Se ainda não há trafo configurado, exibe botão para criar
  if (!trafo) {
    return (
      <div className="painel-trafo">
        <div className="painel-sub">Equipamentos</div>
        <button
          className="btn-trafo-iniciar"
          onClick={() => onEditar({ trafo: novoTrafo() })}
        >
          + Configurar equipamento
        </button>
      </div>
    );
  }

  /** Aplica um patch parcial no DadosTransformador e recalcula elo auto. */
  const patch = (delta: Partial<DadosTransformador>) => {
    const next = { ...trafo, ...delta };
    // Recalcula elo fusível automaticamente, a menos que esteja no modo manual
    if (!next.eloFusivelManual && !("eloFusivel" in delta)) {
      next.eloFusivel = sugerirEloFusivel(next.fases, next.potenciaKva);
    }
    onEditar({ trafo: next });
  };

  const patchElo = (elo: string) => {
    onEditar({ trafo: { ...trafo, eloFusivel: elo, eloFusivelManual: true } });
  };

  const resetEloAuto = () => {
    onEditar({
      trafo: {
        ...trafo,
        eloFusivel: sugerirEloFusivel(trafo.fases, trafo.potenciaKva),
        eloFusivelManual: false,
      },
    });
  };

  return (
    <div className="painel-trafo">
      <div className="painel-sub">Equipamentos</div>

      {/* Transformador: fases + potência (define quantidade de todos os equip.) */}
      <div className="painel-sub trafo-sub">Transformador</div>
      <div className="coord-linha">
        <label className="campo campo-mini">
          <span>Fases</span>
          <select
            value={trafo.fases}
            onChange={(e) => {
              const fases = e.target.value as DadosTransformador["fases"];
              const elo = sugerirEloFusivel(fases, trafo.potenciaKva);
              onEditar({ trafo: { ...trafo, fases, eloFusivel: elo, eloFusivelManual: false } });
            }}
          >
            {FASES_OPCOES.map((f) => (
              <option key={f.valor} value={f.valor}>{f.rotulo}</option>
            ))}
          </select>
        </label>
        <label className="campo campo-mini">
          <span>Potência</span>
          <select
            value={trafo.potenciaKva}
            onChange={(e) => {
              const kva = Number(e.target.value);
              const elo = sugerirEloFusivel(trafo.fases, kva);
              onEditar({ trafo: { ...trafo, potenciaKva: kva, eloFusivel: elo, eloFusivelManual: false } });
            }}
          >
            {POTENCIAS_KVA.map((k) => (
              <option key={k} value={k}>{k} kVA</option>
            ))}
          </select>
        </label>
      </div>

      {/* Equipamentos (quantidade automática por fases) */}
      {(() => {
        const qtd = qtdPorFases(trafo.fases);
        const qtdLabel = qtd > 1 ? `${qtd}×` : "";
        return (
          <>
            {/* Para-raio */}
            <div className="trafo-equip-linha">
              <label className="trafo-toggle trafo-toggle-inline">
                <input
                  type="checkbox"
                  checked={trafo.paraRaio}
                  onChange={(e) => patch({ paraRaio: e.target.checked })}
                />
                <span>Para-raio{qtdLabel && <em className="trafo-qtd"> {qtdLabel}</em>}</span>
              </label>
              {trafo.paraRaio && (
                <select
                  className="trafo-spec-sel"
                  value={trafo.paraRaioSpec ?? ""}
                  onChange={(e) => patch({ paraRaioSpec: e.target.value || undefined })}
                  title="Especificação do para-raio"
                >
                  <option value="">— spec —</option>
                  {PARA_RAIO_SPECS.map((s) => (
                    <option key={s} value={s}>PR{s}</option>
                  ))}
                </select>
              )}
            </div>

            {/* Aterramento */}
            <label className="trafo-toggle">
              <input
                type="checkbox"
                checked={trafo.aterramento}
                onChange={(e) => patch({ aterramento: e.target.checked })}
              />
              Aterramento
            </label>

            {/* Chaves fusíveis + elo */}
            <div className="trafo-equip-linha">
              <label className="trafo-toggle trafo-toggle-inline">
                <input
                  type="checkbox"
                  checked={trafo.chaveFusivel}
                  onChange={(e) => patch({ chaveFusivel: e.target.checked })}
                />
                <span>Chave fusível{qtdLabel && <em className="trafo-qtd"> {qtdLabel}</em>}</span>
              </label>
              {trafo.chaveFusivel && (
                <select
                  className="trafo-spec-sel"
                  value={trafo.chaveFusivelSpec ?? ""}
                  onChange={(e) => patch({ chaveFusivelSpec: e.target.value || undefined })}
                  title="Especificação da chave fusível"
                >
                  <option value="">— spec —</option>
                  {CHFU_SPECS.map((s) => (
                    <option key={s} value={s}>CHFU{s}</option>
                  ))}
                </select>
              )}
            </div>

            {/* Elo fusível (auto-sugerido ou manual) */}
            {trafo.chaveFusivel && (
              <div className="trafo-elo">
                <label className="campo campo-mini">
                  <span>
                    Elo fusível{qtdLabel && ` ${qtdLabel}`}
                    {trafo.eloFusivelManual ? " (manual)" : " (auto)"}
                  </span>
                  <select value={trafo.eloFusivel ?? ""} onChange={(e) => patchElo(e.target.value)}>
                    <option value="">— selecionar —</option>
                    {ELOS_FUSIVEL.map((e) => (
                      <option key={e} value={e}>ELO{e}</option>
                    ))}
                  </select>
                </label>
                {trafo.eloFusivelManual && (
                  <button className="btn-mini-sec trafo-elo-auto" onClick={resetEloAuto}>
                    Recalcular
                  </button>
                )}
              </div>
            )}
          </>
        );
      })()}

      {/* Estrutura secundária */}
      <label className="campo">
        <span>Estrutura secundária</span>
        <input
          type="text"
          defaultValue={trafo.estruturaSecundaria ?? ""}
          placeholder="ex.: EDB1, EM1, E2F1"
          onBlur={(e) =>
            patch({ estruturaSecundaria: e.target.value.trim() || undefined })
          }
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLElement).blur(); }}
        />
      </label>

      {/* Iluminação pública */}
      <label className="trafo-toggle">
        <input
          type="checkbox"
          checked={trafo.iluminacaoPublica}
          onChange={(e) => patch({ iluminacaoPublica: e.target.checked })}
        />
        Iluminação pública
      </label>
      {trafo.iluminacaoPublica && (
        <label className="campo">
          <span>Tipo / potência</span>
          <input
            type="text"
            defaultValue={trafo.iluminacaoTipo ?? ""}
            placeholder="ex.: LED 100W"
            onBlur={(e) =>
              patch({ iluminacaoTipo: e.target.value.trim() || undefined })
            }
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLElement).blur(); }}
          />
        </label>
      )}

      {/* Compartilhamento */}
      <label className="trafo-toggle">
        <input
          type="checkbox"
          checked={trafo.compartilhamento}
          onChange={(e) => patch({ compartilhamento: e.target.checked })}
        />
        Compartilhamento de infraestrutura
      </label>
      {trafo.compartilhamento && (
        <label className="campo">
          <span>Detalhe</span>
          <textarea
            rows={2}
            defaultValue={trafo.compartilhamentoDetalhe ?? ""}
            placeholder="ex.: Telecom, fibra óptica"
            onBlur={(e) =>
              patch({ compartilhamentoDetalhe: e.target.value.trim() || undefined })
            }
          />
        </label>
      )}

      <button
        className="btn-mini-sec trafo-remover"
        onClick={() => onEditar({ trafo: undefined })}
      >
        Remover configuração
      </button>
    </div>
  );
}
