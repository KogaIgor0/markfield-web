import { useRef, useState } from "react";
import type { DadosPrancha, Ponto, Projeto } from "../domain/model";
import { RAIOS_M, lerCoordenada } from "../domain/situacao";
import { buscarRota, chaveRota } from "../geo/rota";
import type { RotaSituacao } from "../domain/model";
import { rotuloTipo } from "../domain/model";
import { quebrarObservacao } from "../domain/observacao";

/**
 * Carimbo e caixa de logotipo da prancha (Folha 1) + janela "Dados da prancha".
 * Blocos: CLIENTE · OBRA · RESPONSÁVEL TÉCNICO · CONCESSIONÁRIA · APROVAÇÃO e,
 * embaixo, a faixa do PROJETO (nome, nº, revisão, escala, folha, data).
 * Campo em branco = espaço em branco na folha (nada é inventado).
 */

const CHAVE_PADRAO = "mf.dadosPranchaPadrao";

/** Dados que se repetem de projeto em projeto (responsável, concessionária, logotipo). */
export function lerPadraoPrancha(): DadosPrancha {
  try {
    const s = localStorage.getItem(CHAVE_PADRAO);
    return s ? (JSON.parse(s) as DadosPrancha) : {};
  } catch {
    return {};
  }
}
function gravarPadraoPrancha(d: DadosPrancha) {
  try {
    const { responsavel, concessionaria, logo } = d;
    localStorage.setItem(CHAVE_PADRAO, JSON.stringify({ responsavel, concessionaria, logo }));
  } catch {
    /* sem armazenamento: ignora */
  }
}

// --------------------------------------------------------------------------
// Desenho na folha
// --------------------------------------------------------------------------

/** Altura da caixa de logotipo + respiro (mm) — o resto do painel desce por isso. */
export const LOGO_H = 24;
export const LOGO_TOTAL = LOGO_H + 5;

export function CaixaLogo({ x, y, w, logo }: { x: number; y: number; w: number; logo?: DadosPrancha["logo"] }) {
  const bx = x + 3, by = y + 3, bw = w - 6;
  return (
    <g data-camada="MF_LOGO">
      <rect x={bx} y={by} width={bw} height={LOGO_H} fill="none" stroke="#000" strokeWidth={0.3} />
      {logo ? (
        <image href={logo.dataUrl} x={bx + 1} y={by + 1} width={bw - 2} height={LOGO_H - 2} preserveAspectRatio="xMidYMid meet" />
      ) : (
        <text x={bx + bw / 2} y={by + LOGO_H / 2 + 0.8} fontSize={2.2} textAnchor="middle" fill="#999">
          LOGOTIPO
        </text>
      )}
    </g>
  );
}

function maiusc(s?: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

/** Quebra o texto para caber em `larg` mm (fonte `fs`), no máximo `max` linhas. */
function ajustar(texto: string | undefined, larg: number, fs: number, max = 1): string[] {
  if (!texto || !texto.trim()) return [];
  const cols = Math.max(4, Math.floor(larg / (fs * 0.5)));
  return quebrarObservacao(texto.trim(), cols, max);
}

export function Carimbo({ x, y, w, h, projeto, escala, folhaTxt }: {
  x: number; y: number; w: number; h: number; projeto: Projeto; escala: number; folhaTxt: string;
}) {
  const meta = projeto.meta;
  const d = meta.dadosPrancha ?? {};
  const dataTxt = d.projeto?.data || new Date(meta.atualizadoEm || meta.criadoEm || Date.now()).toLocaleDateString("pt-BR");
  const faixaH = 8;
  const corpoH = h - faixaH;
  const frac = [0.2, 0.22, 0.2, 0.16, 0.22];
  const xs: number[] = [];
  let acc = x;
  for (const f of frac) { xs.push(acc); acc += w * f; }
  xs.push(x + w);

  type Bloco = { rot: string; linhas: string[][] };
  const larg = (i: number) => xs[i + 1] - xs[i] - 5;
  const FS = 2.2;
  const concNome = d.concessionaria?.nome || maiusc(meta.concessionaria);
  const registro = [d.responsavel?.titulo, d.responsavel?.registro].filter(Boolean).join(" · ");
  const blocos: Bloco[] = [
    {
      rot: "CLIENTE",
      linhas: [
        ajustar(d.cliente?.nome, larg(0), FS, 2),
        ajustar(d.cliente?.documento, larg(0), FS),
        ajustar(d.cliente?.endereco, larg(0), FS, 2),
        ajustar(d.cliente?.contato, larg(0), FS),
      ],
    },
    {
      rot: "OBRA",
      linhas: [
        ajustar(d.obra?.descricao, larg(1), FS, 2),
        ajustar(d.obra?.local, larg(1), FS, 2),
        ajustar(d.obra?.municipio, larg(1), FS),
        ajustar(d.obra?.ordem ? `Ordem: ${d.obra.ordem}` : "", larg(1), FS),
      ],
    },
    {
      rot: "RESPONSÁVEL TÉCNICO",
      linhas: [
        ajustar(d.responsavel?.nome, larg(2), FS, 2),
        ajustar(registro, larg(2), FS),
        ajustar(d.responsavel?.art ? (/^(ART|TRT)/i.test(d.responsavel.art.trim()) ? d.responsavel.art : `ART: ${d.responsavel.art}`) : "", larg(2), FS),
        ajustar(d.responsavel?.contato, larg(2), FS),
      ],
    },
    {
      rot: "CONCESSIONÁRIA",
      linhas: [
        ajustar(concNome, larg(3), FS, 2),
        ajustar(d.concessionaria?.area, larg(3), FS),
        ajustar(d.concessionaria?.numeroProjeto ? `Nº ${d.concessionaria.numeroProjeto}` : "", larg(3), FS),
      ],
    },
    { rot: "APROVAÇÃO", linhas: [] },
  ];

  const faixa = [
    meta.nome || "—",
    d.projeto?.numero ? `Nº ${d.projeto.numero}` : "",
    d.projeto?.revisao ? `Rev. ${d.projeto.revisao}` : "",
    `Escala 1:${escala}`,
    `Folha ${folhaTxt}`,
    dataTxt,
    d.projeto?.desenhista ? `Desenho: ${d.projeto.desenhista}` : "",
  ].filter(Boolean).join("   ·   ");

  return (
    <g data-camada="MF_CARIMBO">
      {/* divisórias verticais dos blocos */}
      {xs.slice(1, -1).map((vx, i) => (
        <line key={i} x1={vx} y1={y} x2={vx} y2={y + corpoH} stroke="#000" strokeWidth={0.3} />
      ))}
      {/* faixa do projeto */}
      <line x1={x} y1={y + corpoH} x2={x + w} y2={y + corpoH} stroke="#000" strokeWidth={0.3} />
      {blocos.map((b, i) => {
        let ty = y + 8.6;
        return (
          <g key={b.rot}>
            <text x={xs[i] + 2.5} y={y + 4.2} fontSize={1.9} fontWeight="bold" fill="#555">
              {b.rot}
            </text>
            {b.linhas.map((ls) =>
              ls.map((l, j) => {
                const el = (
                  <text key={`${ty}-${j}`} x={xs[i] + 2.5} y={ty} fontSize={FS} fill="#000">
                    {l}
                  </text>
                );
                ty += 3.4;
                return el;
              }),
            )}
          </g>
        );
      })}
      <text x={x + 3} y={y + corpoH + 5.2} fontSize={2.4} fill="#000">
        {faixa}
      </text>
    </g>
  );
}

// --------------------------------------------------------------------------
// Janela "Dados da prancha"
// --------------------------------------------------------------------------

type Grupo = "cliente" | "obra" | "responsavel" | "concessionaria" | "projeto";
const CAMPOS: { grupo: Grupo; titulo: string; campos: [string, string][] }[] = [
  { grupo: "cliente", titulo: "Cliente", campos: [["nome", "Nome / razão social"], ["documento", "CPF / CNPJ"], ["endereco", "Endereço"], ["contato", "Contato"]] },
  { grupo: "obra", titulo: "Obra", campos: [["descricao", "Descrição da obra"], ["local", "Local / endereço da obra"], ["municipio", "Município / UF"], ["ordem", "Nº da ordem / pedido"]] },
  { grupo: "responsavel", titulo: "Responsável técnico", campos: [["nome", "Nome"], ["titulo", "Título (ex.: Eng. Eletricista)"], ["registro", "Registro (CREA/CFT)"], ["art", "ART / TRT"], ["contato", "Contato"]] },
  { grupo: "concessionaria", titulo: "Concessionária", campos: [["nome", "Nome"], ["area", "Área / regional"], ["numeroProjeto", "Nº do projeto na concessionária"]] },
  { grupo: "projeto", titulo: "Projeto", campos: [["numero", "Nº do projeto"], ["revisao", "Revisão"], ["data", "Data (vazio = data da edição)"], ["desenhista", "Desenhista"]] },
];

const LOGO_MAX_BYTES = 400_000;

/** Lê a imagem, reduz rasters para no máx. 800 px e devolve um data URL. */
async function lerLogo(file: File): Promise<{ nome: string; dataUrl: string }> {
  const ler = () =>
    new Promise<string>((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => rej(new Error("Não consegui ler a imagem."));
      fr.readAsDataURL(file);
    });
  const url = await ler();
  if (/^data:image\/svg/.test(url)) {
    if (url.length > LOGO_MAX_BYTES * 1.4) throw new Error("SVG muito grande (máx. ~400 KB).");
    return { nome: file.name, dataUrl: url };
  }
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("Formato não reconhecido. Use PNG, JPG ou SVG."));
    i.src = url;
  });
  const k = Math.min(1, 800 / Math.max(img.width, img.height));
  const cv = document.createElement("canvas");
  cv.width = Math.round(img.width * k);
  cv.height = Math.round(img.height * k);
  cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
  const png = /png|gif|webp/.test(file.type);
  return { nome: file.name, dataUrl: cv.toDataURL(png ? "image/png" : "image/jpeg", 0.88) };
}

export function DadosPranchaModal({ inicial, pontos, destinoAuto, onSalvar, onEscolherNoMapa, onFechar }: {
  inicial?: DadosPrancha;
  pontos: Ponto[];
  /** Coordenada do ponto do projeto automático (1º trafo novo), usada para a rota quando nenhum ponto é escolhido. */
  destinoAuto?: { lat: number; lng: number };
  onSalvar: (d: DadosPrancha) => void;
  /** Salva o que está digitado e vai para o mapa escolher o ponto de referência (marco). */
  onEscolherNoMapa?: (d: DadosPrancha) => void;
  onFechar: () => void;
}) {
  const padrao = useRef(lerPadraoPrancha()).current;
  // Campos vazios do projeto são preenchidos com os dados que você já usou antes (responsável, concessionária, logotipo).
  const [dados, setDados] = useState<DadosPrancha>(() => ({
    ...inicial,
    responsavel: inicial?.responsavel ?? padrao.responsavel,
    concessionaria: inicial?.concessionaria ?? padrao.concessionaria,
    logo: inicial?.logo ?? padrao.logo,
  }));
  const [erro, setErro] = useState("");
  const ref0 = inicial?.situacao?.referencia;
  const [refNome, setRefNome] = useState(ref0?.nome ?? "");
  const [refCoord, setRefCoord] = useState(ref0 ? `${ref0.lat.toFixed(6)}, ${ref0.lng.toFixed(6)}` : "");
  const [rota, setRota] = useState<RotaSituacao | undefined>(inicial?.situacao?.rota);
  const [rotaMsg, setRotaMsg] = useState("");
  const [rotaBusy, setRotaBusy] = useState(false);
  const destinoSel = (() => {
    const id = dados.situacao?.pontoId;
    const p = id ? pontos.find((q) => q.id === id) : undefined;
    return p?.wgs84 ?? destinoAuto;
  })();
  const coordOk = refCoord.trim() === "" || lerCoordenada(refCoord) !== null;
  /** Dados finais: junta o marco digitado (se a coordenada for válida). */
  const finais = (): DadosPrancha => {
    const c = lerCoordenada(refCoord);
    const sit = { ...dados.situacao };
    if (c) sit.referencia = { ...c, nome: refNome.trim() || undefined };
    else delete sit.referencia;
    // A rota só vale se o marco e a obra continuam os mesmos de quando foi calculada.
    if (c && destinoSel && rota && rota.chave === chaveRota(c, destinoSel)) sit.rota = rota;
    else delete sit.rota;
    return { ...dados, situacao: sit };
  };
  const arq = useRef<HTMLInputElement>(null);
  const usouPadrao = !inicial?.responsavel && !!padrao.responsavel;

  const set = (g: Grupo, c: string, v: string) =>
    setDados((d) => ({ ...d, [g]: { ...(d[g] as Record<string, string> | undefined), [c]: v } }));

  return (
    <div className="dp-fundo" onClick={onFechar}>
      <div className="dp-janela" onClick={(e) => e.stopPropagation()}>
        <div className="dp-topo">
          <strong>Dados da prancha</strong>
          <button className="dp-x" onClick={onFechar} aria-label="Fechar">×</button>
        </div>
        {usouPadrao && <div className="dp-aviso">Responsável, concessionária e logotipo vieram dos dados que você usou na última vez.</div>}
        <div className="dp-corpo">
          <fieldset className="dp-grupo">
            <legend>Logotipo</legend>
            <div className="dp-logo-linha">
              <div className="dp-logo-prev">
                {dados.logo ? <img src={dados.logo.dataUrl} alt="Logotipo" /> : <span>sem logotipo</span>}
              </div>
              <div className="dp-logo-acoes">
                <button className="dp-btn" onClick={() => arq.current?.click()}>Escolher imagem…</button>
                {dados.logo && (
                  <button className="dp-btn" onClick={() => setDados((d) => ({ ...d, logo: undefined }))}>Remover</button>
                )}
                <small>PNG, JPG ou SVG. Reduzido automaticamente. No DXF sai só a moldura da caixa.</small>
                {erro && <small className="dp-erro">{erro}</small>}
              </div>
              <input
                ref={arq}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try {
                    setErro("");
                    const logo = await lerLogo(f);
                    setDados((d) => ({ ...d, logo }));
                  } catch (err) {
                    setErro((err as Error).message);
                  }
                }}
              />
            </div>
          </fieldset>
          <fieldset className="dp-grupo">
            <legend>Planta de situação e QR code</legend>
            <label className="dp-chk">
              <input
                type="checkbox"
                checked={!dados.situacao?.ocultar}
                onChange={(e) => setDados((d) => ({ ...d, situacao: { ...d.situacao, ocultar: !e.target.checked } }))}
              />
              Mostrar planta de situação e QR code na prancha
            </label>
            <div className="dp-campos">
              <label>
                <span>Ponto do projeto a localizar (destino do trajeto e do QR)</span>
                <select
                  value={dados.situacao?.pontoId ?? ""}
                  onChange={(e) => setDados((d) => ({ ...d, situacao: { ...d.situacao, pontoId: e.target.value || undefined } }))}
                >
                  <option value="">Automático (1º transformador novo)</option>
                  {pontos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {`${p.numero ? "P" + p.numero : "sem nº"} · ${rotuloTipo(p.tipo)}`}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Fundo da planta</span>
                <select
                  value={dados.situacao?.fundo ?? "hibrido"}
                  onChange={(e) => setDados((d) => ({ ...d, situacao: { ...d.situacao, fundo: e.target.value as "satelite" | "hibrido" | "ruas" } }))}
                >
                  <option value="hibrido">Híbrido (satélite + ruas e nomes)</option>
                  <option value="satelite">Satélite</option>
                  <option value="ruas">Mapa de ruas</option>
                </select>
              </label>
              <label>
                <span>Raio da planta (usado só quando não há ponto de referência)</span>
                <select
                  value={String(dados.situacao?.raioM ?? "")}
                  disabled={refCoord.trim() !== ""}
                  onChange={(e) => setDados((d) => ({ ...d, situacao: { ...d.situacao, raioM: e.target.value ? Number(e.target.value) : undefined } }))}
                >
                  <option value="">Automático (cobre a rede nova)</option>
                  {RAIOS_M.map((r) => (
                    <option key={r} value={r}>{r >= 1000 ? `${r / 1000} km` : `${r} m`}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Ponto de referência (marco): nome</span>
                <input value={refNome} placeholder="ex.: Igreja Matriz, Posto Shell" onChange={(e) => setRefNome(e.target.value)} />
              </label>
              <label>
                <span>Coordenada do marco (cole do Google Maps: lat, lng)</span>
                <input value={refCoord} placeholder="-22.433900, -46.812300" onChange={(e) => setRefCoord(e.target.value)} style={coordOk ? undefined : { borderColor: "#b3261e" }} />
              </label>
            </div>
            <div className="dp-logo-acoes" style={{ marginTop: 8 }}>
              {onEscolherNoMapa && (
                <button className="dp-btn" onClick={() => onEscolherNoMapa(finais())}>Escolher o marco no mapa…</button>
              )}
              {refCoord.trim() !== "" && (
                <button className="dp-btn" onClick={() => { setRefCoord(""); setRefNome(""); setRota(undefined); setRotaMsg(""); }}>Remover marco</button>
              )}
              {coordOk && refCoord.trim() !== "" && destinoSel && (
                <button
                  className="dp-btn"
                  disabled={rotaBusy}
                  onClick={async () => {
                    const c = lerCoordenada(refCoord)!;
                    setRotaBusy(true);
                    setRotaMsg("Buscando a rota…");
                    try {
                      const r = await buscarRota(c, destinoSel);
                      setRota(r);
                      setRotaMsg(`Rota pelas ruas: ${r.distM >= 1000 ? (r.distM / 1000).toFixed(2).replace(".", ",") + " km" : Math.round(r.distM) + " m"}${r.duracaoS ? ` (~${Math.max(1, Math.round(r.duracaoS / 60))} min de carro)` : ""}. Clique em "Aplicar na prancha" para usar.`);
                    } catch (e) {
                      setRota(undefined);
                      setRotaMsg((e as Error).message);
                    } finally {
                      setRotaBusy(false);
                    }
                  }}
                >
                  {rota && rota.chave === chaveRota(lerCoordenada(refCoord)!, destinoSel) ? "Recalcular rota pelas ruas" : "Traçar rota pelas ruas"}
                </button>
              )}
              <small>
                {rotaMsg ||
                  (coordOk
                    ? rota
                      ? "Rota pelas ruas guardada. Se mudar o marco ou a obra, recalcule."
                      : "A planta mostra o trajeto do marco até a obra (linha reta, ou pelas ruas se você traçar a rota)."
                    : "Coordenada inválida — use o formato: -22.433900, -46.812300")}
              </small>
            </div>
          </fieldset>
          {CAMPOS.map((g) => (
            <fieldset className="dp-grupo" key={g.grupo}>
              <legend>{g.titulo}</legend>
              <div className="dp-campos">
                {g.campos.map(([c, rot]) => (
                  <label key={c}>
                    <span>{rot}</span>
                    <input
                      value={(dados[g.grupo] as Record<string, string> | undefined)?.[c] ?? ""}
                      onChange={(e) => set(g.grupo, c, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <div className="dp-rodape">
          <button className="dp-btn" onClick={onFechar}>Cancelar</button>
          <button
            className="dp-btn dp-ok"
            disabled={!coordOk}
            onClick={() => {
              const f = finais();
              gravarPadraoPrancha(f);
              onSalvar(f);
            }}
          >
            Aplicar na prancha
          </button>
        </div>
      </div>
    </div>
  );
}
