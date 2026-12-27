import type { Ponto, Projeto } from "../domain/model";
import { ehTipoExistente } from "../domain/model";
import { quebrarObservacao } from "../domain/observacao";
import { ROTULO_CONDICAO } from "../domain/cabos";
import { CAPACIDADE_PADRAO_DAN, type EsforcoPoste, type RedeEsforcos } from "../domain/esforco";
import { layoutFolha, PAD, type LayoutFolha, type Regiao } from "../domain/prancha";
import { CaixaLogo, Carimbo } from "./CarimboPrancha";

/**
 * Folha de CÁLCULO — memória de cálculo dos esforços mecânicos nos postes.
 * Tabela (uma linha por poste novo, com cada lança e a resultante) + diagramas
 * vetoriais dos postes com estai. Pagina sozinha quando a tabela não cabe.
 */

const COL_FRAC = [0.06, 0.09, 0.37, 0.055, 0.055, 0.06, 0.1, 0.06, 0.15]; // poste, estrutura, lanças, Rx, Ry, R, direção, cap., resultado+estai
const ALT_TITULO = 28; // título à esquerda + logotipo à direita (1ª folha)
const ALT_COND = 36; // bloco "condições de projeto" + tração H
const ALT_CAB = 8;
const DIAG = 58; // lado de cada diagrama (mm)
const AZUL = "#1a4fd6";

export function cardeal(az: number): string {
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(az / 45) % 8];
}

/**
 * A folha de cálculo é sempre A4 paisagem (independe do tamanho da planta) e usa a largura toda:
 * não tem a coluna direita da planta. Se a tabela não couber, continua em outras folhas A4.
 */
export function layoutCalculo(): { layout: LayoutFolha; desenho: Regiao } {
  const layout = layoutFolha("A4", "paisagem");
  const m = layout.moldura;
  return { layout, desenho: { x: m.x + PAD, y: m.y + PAD, w: m.w - 2 * PAD, h: layout.carimbo.y - m.y - 2 * PAD } };
}

interface Item {
  p: Ponto;
  e: EsforcoPoste;
}

/** Postes NOVOS que recebem lanças, na ordem do projeto. */
export function itensCalculo(projeto: Projeto, esforcos: RedeEsforcos | null): Item[] {
  if (!esforcos) return [];
  const out: Item[] = [];
  for (const p of projeto.pontos) {
    if (ehTipoExistente(p.tipo)) continue;
    const e = esforcos.postes.get(p.id);
    if (e && (e.lancas?.length ?? 0) > 0) out.push({ p, e });
  }
  return out;
}

const altLinha = (it: Item) => Math.max(12, 3.5 * (it.e.lancas?.length ?? 1) + 4.5);
const precisaDiagrama = (it: Item) => it.e.precisaEstai || it.e.estais.length > 0;

interface Pagina {
  linhas: { it: Item; y: number; h: number }[];
  diagramas: { it: Item; x: number; y: number }[];
  /** Posição do bloco "condições de projeto" (só uma vez, depois da tabela). */
  condicoes?: { y: number };
}

/** Distribui linhas, condições e diagramas em páginas (altura útil = área de desenho). */
export function paginarCalculo(projeto: Projeto, esforcos: RedeEsforcos | null, desenho: Regiao): Pagina[] {
  const itens = itensCalculo(projeto, esforcos);
  const paginas: Pagina[] = [{ linhas: [], diagramas: [] }];
  const limite = desenho.y + desenho.h;
  const atual = () => paginas[paginas.length - 1];
  const novaPagina = () => { paginas.push({ linhas: [], diagramas: [] }); return desenho.y + 8 + ALT_CAB; };
  let y = desenho.y + ALT_TITULO + ALT_CAB;
  for (const it of itens) {
    const h = altLinha(it);
    if (y + h > limite) y = novaPagina();
    atual().linhas.push({ it, y, h });
    y += h;
  }
  if (itens.length) {
    y += 5;
    if (y + ALT_COND > limite) { novaPagina(); y = desenho.y + 8; }
    atual().condicoes = { y };
    y += ALT_COND + 4;
  }
  const diag = itens.filter(precisaDiagrama);
  if (diag.length) {
    const cols = Math.max(1, Math.floor((desenho.w + 2) / (DIAG + 2)));
    let col = 0;
    let yTopo = y + 6;
    if (yTopo + DIAG > limite) { novaPagina(); yTopo = desenho.y + 14; }
    for (const it of diag) {
      if (col === 0 && yTopo + DIAG > limite) { novaPagina(); yTopo = desenho.y + 14; }
      atual().diagramas.push({ it, x: desenho.x + col * (DIAG + 2), y: yTopo });
      col++;
      if (col >= cols) { col = 0; yTopo += DIAG + 2; }
    }
  }
  return paginas;
}

// --------------------------------------------------------------------------

function Seta({ x, y, ang, comp, cor, tracejada, sw = 0.5 }: {
  x: number; y: number; ang: number; comp: number; cor: string; tracejada?: boolean; sw?: number;
}) {
  const a = (ang * Math.PI) / 180;
  const ux = Math.sin(a), uy = -Math.cos(a);
  const x2 = x + ux * comp, y2 = y + uy * comp;
  const hx = x + ux * (comp - 2.2), hy = y + uy * (comp - 2.2);
  return (
    <g>
      <line x1={x} y1={y} x2={hx} y2={hy} stroke={cor} strokeWidth={sw} strokeDasharray={tracejada ? "2 1.2" : undefined} />
      <polygon points={`${x2},${y2} ${hx - uy * 0.9},${hy + ux * 0.9} ${hx + uy * 0.9},${hy - ux * 0.9}`} fill={cor} stroke="none" />
    </g>
  );
}

function Diagrama({ it, x, y, rotulo }: { it: Item; x: number; y: number; rotulo: (id: string) => string }) {
  const { p, e } = it;
  const cx = x + DIAG / 2, cy = y + DIAG / 2 + 0.5;
  const lancas = e.lancas ?? [];
  const hMax = Math.max(e.esforcoDaN, ...lancas.map((l) => l.H), 1);
  const esc = 13 / hMax; // mm por daN
  const az = e.azimuteEsforco;
  return (
    <g data-camada="MF_CALC_DIAGRAMA">
      <rect x={x} y={y} width={DIAG} height={DIAG} fill="none" stroke="#000" strokeWidth={0.25} />
      <text x={x + 2} y={y + 4} fontSize={2.4} fontWeight="bold" fill="#000">
        {`P${p.numero ?? "?"} · R = ${Math.round(e.esforcoDaN)} daN`}
      </text>
      <circle cx={cx} cy={cy} r={1.2} fill="#000" />
      {lancas.map((l, i) => {
        const comp = Math.max(4, l.H * esc);
        const a = (l.azimute * Math.PI) / 180;
        const tx = cx + Math.sin(a) * (comp + 3.5), ty = cy - Math.cos(a) * (comp + 3.5);
        const ancora = Math.sin(a) > 0.3 ? "start" : Math.sin(a) < -0.3 ? "end" : "middle";
        return (
          <g key={i}>
            <Seta x={cx} y={cy} ang={l.azimute} comp={comp} cor="#000" sw={0.35} />
            <text x={tx} y={ty + 0.7} fontSize={1.8} textAnchor={ancora} fill="#000">{`H${i + 1} ${Math.round(l.H)}`}</text>
            <text x={tx} y={ty + 2.8} fontSize={1.6} textAnchor={ancora} fill="#555">{`→ ${rotulo(l.vizId)}`}</text>
          </g>
        );
      })}
      {az !== undefined && <Seta x={cx} y={cy} ang={az} comp={Math.max(5, e.esforcoDaN * esc)} cor={AZUL} sw={0.8} />}
      {az !== undefined && e.estais.map((es) => (
        <Seta key={es.id} x={cx} y={cy} ang={es.azimuteGraus} comp={14} cor="#000" tracejada sw={0.4} />
      ))}
      {e.estais.length === 0 && e.precisaEstai && e.sugestaoAzimute !== undefined && (
        <Seta x={cx} y={cy} ang={e.sugestaoAzimute} comp={14} cor="#b00" tracejada sw={0.4} />
      )}
      <text x={x + 2} y={y + DIAG - 6.2} fontSize={1.8} fill={AZUL}>
        {az !== undefined ? `R az ${Math.round(az)}° (${cardeal(az)}) · estai no sentido oposto` : ""}
      </text>
      <text x={x + 2} y={y + DIAG - 3} fontSize={1.6} fill="#555">preto: H · azul: R · tracejado: estai (verm. = sugerido)</text>
    </g>
  );
}

// --------------------------------------------------------------------------

export function FolhaCalculo({
  projeto, esforcos, rotulosEstrutura, escala, folhaTxt, paginas, pagina,
}: {
  projeto: Projeto;
  esforcos: RedeEsforcos | null;
  rotulosEstrutura: Map<string, string>;
  escala: number;
  folhaTxt: string;
  paginas: Pagina[];
  pagina: number;
}) {
  const { layout, desenho } = layoutCalculo();
  const { W, H, moldura, carimbo } = layout;
  const pg = paginas[Math.min(pagina, paginas.length - 1)];
  const porId = new Map(projeto.pontos.map((p) => [p.id, p]));
  const rotulo = (id: string) => {
    const q = porId.get(id);
    return q?.numero ? `P${q.numero}` : q ? "poste s/ nº" : "?";
  };
  const xs: number[] = [desenho.x];
  for (const f of COL_FRAC) xs.push(xs[xs.length - 1] + desenho.w * f);
  const topoTab = desenho.y + (pagina === 0 ? ALT_TITULO : 8);
  const cab = ["POSTE", "ESTRUTURA", "LANÇAS (vão · cabo · H · azimute)", "Rx", "Ry", "R", "DIREÇÃO", "CAP.", "RESULTADO · ESTAI"];
  const temDiag = pg.diagramas.length > 0;
  const cabos = new Map<string, number>();
  for (const l of paginas.flatMap((p) => p.linhas).flatMap((r) => r.it.e.lancas ?? [])) cabos.set(l.cabo + (l.reduzida ? " (red.)" : ""), l.H);
  const cond = esforcos ? ROTULO_CONDICAO[esforcos.condicao] : "—";
  const notas = [
    `Condição de vento: ${cond}.`,
    "Método: R = |Σ Hᵢ·ûᵢ| — soma vetorial das trações H das lanças que chegam ao poste (coordenadas UTM).",
    "Azimute: 0° = Norte, sentido horário. A resultante aponta para onde a rede puxa o poste; o estai é ancorado no sentido oposto.",
    `Capacidade: a do poste definido no catálogo; sem poste definido, padrão ${CAPACIDADE_PADRAO_DAN} daN.`,
    "Tração H dos cabos: DIS-NOR-018 (Tab. 14). Valores estimados podem estar marcados no quadro de materiais da Folha 1.",
  ];

  return (
    <svg className="prancha-svg" viewBox={`0 0 ${W} ${H}`} width={`${W}mm`} height={`${H}mm`} xmlns="http://www.w3.org/2000/svg">
      <rect x={0} y={0} width={W} height={H} fill="#ffffff" />
      <rect data-camada="MF_MOLDURA" x={moldura.x} y={moldura.y} width={moldura.w} height={moldura.h} fill="none" stroke="#000" strokeWidth={0.5} />
      <line data-camada="MF_MOLDURA" x1={moldura.x} y1={carimbo.y} x2={moldura.x + moldura.w} y2={carimbo.y} stroke="#000" strokeWidth={0.5} />

      <g data-camada="MF_CALC">
        {pagina === 0 && (
          <g>
            <text x={desenho.x} y={desenho.y + 6} fontSize={4.2} fontWeight="bold" fill="#000">MEMÓRIA DE CÁLCULO — ESFORÇOS MECÂNICOS NOS POSTES</text>
            <text x={desenho.x} y={desenho.y + 11} fontSize={2.4} fill="#444">{`Projeto: ${projeto.meta.nome || "—"}  ·  postes novos com suas lanças, resultante R e verificação do estai`}</text>
          </g>
        )}
        {pg.linhas.length > 0 && (
          <g>
            {/* cabeçalho da tabela */}
            <rect x={desenho.x} y={topoTab} width={desenho.w} height={ALT_CAB} fill="#ececec" stroke="#000" strokeWidth={0.25} />
            {cab.map((c, i) => (
              <text key={c} x={xs[i] + 1.5} y={topoTab + 5} fontSize={1.9} fontWeight="bold" fill="#000">{c}</text>
            ))}
            {pg.linhas.map(({ it, y, h }) => {
              const { p, e } = it;
              const lancas = e.lancas ?? [];
              const cap = Math.round(e.capacidadeDaN);
              const razao = cap > 0 ? e.esforcoDaN / cap : 0;
              const azs = e.estais.map((s) => `az ${Math.round(s.azimuteGraus)}°`).join(", ");
              const resultado = !e.precisaEstai
                ? `Aguenta (R/cap ${razao.toFixed(2).replace(".", ",")})`
                : e.estais.length > 0
                  ? `ESTAI INSTALADO (${e.estais.length})`
                  : "PENDENTE — estai";
              const estaiTxt = azs || (e.precisaEstai && e.sugestaoAzimute !== undefined ? `sugerido az ${Math.round(e.sugestaoAzimute)}°` : "—");
              const sgn = (v: number) => (v >= 0 ? "+" : "−") + Math.abs(Math.round(v));
              const t = (i: number, s: string, extra: object = {}) => (
                <text x={xs[i] + 1.5} y={y + 5} fontSize={2.2} fill="#000" {...extra}>{s}</text>
              );
              return (
                <g key={p.id}>
                  <rect x={desenho.x} y={y} width={desenho.w} height={h} fill="none" stroke="#000" strokeWidth={0.15} />
                  {t(0, `P${p.numero ?? "?"}`, { fontWeight: "bold" })}
                  {p.posteTipo && <text x={xs[0] + 1.5} y={y + 8.5} fontSize={1.7} fill="#555">{p.posteTipo}</text>}
                  {t(1, rotulosEstrutura.get(p.id) ?? "—")}
                  {lancas.map((l, i) => (
                    <text key={i} x={xs[2] + 1.5} y={y + 4.6 + i * 3.5} fontSize={2}>
                      {`H${i + 1}  → ${rotulo(l.vizId)} · ${Math.round(l.distM)} m · ${l.cabo}${l.reduzida ? " (red.)" : ""} · ${Math.round(l.H)} daN · az ${Math.round(l.azimute)}°`}
                    </text>
                  ))}
                  {t(3, sgn(e.rx ?? 0))}
                  {t(4, sgn(e.ry ?? 0))}
                  {t(5, `${Math.round(e.esforcoDaN)}`, { fontWeight: "bold", fill: AZUL })}
                  {t(6, e.azimuteEsforco !== undefined ? `az ${Math.round(e.azimuteEsforco)}° (${cardeal(e.azimuteEsforco)})` : "—")}
                  {t(7, `${cap}`)}
                  <text x={xs[8] + 1.5} y={y + 5} fontSize={2} fontWeight={e.precisaEstai ? "bold" : undefined} fill={e.pendente ? "#b00" : "#000"}>{resultado}</text>
                  <text x={xs[8] + 1.5} y={y + 8.6} fontSize={1.9} fill="#333">{`Estai: ${estaiTxt}`}</text>
                </g>
              );
            })}
            {xs.slice(1, -1).map((vx, i) => (
              <line key={i} x1={vx} y1={topoTab} x2={vx} y2={pg.linhas[pg.linhas.length - 1].y + pg.linhas[pg.linhas.length - 1].h} stroke="#000" strokeWidth={0.15} />
            ))}
          </g>
        )}
        {pg.linhas.length === 0 && pg.diagramas.length === 0 && (
          <text x={desenho.x} y={desenho.y + 24} fontSize={2.8} fill="#666">Sem postes novos com lanças para calcular.</text>
        )}
        {temDiag && (
          <g>
            <text x={desenho.x} y={pg.diagramas[0].y - 3} fontSize={2.8} fontWeight="bold" fill="#000">DIAGRAMAS VETORIAIS — POSTES COM ESTAI</text>
            {pg.diagramas.map(({ it, x, y }) => (
              <Diagrama key={it.p.id} it={it} x={x} y={y} rotulo={rotulo} />
            ))}
          </g>
        )}
      </g>

      {/* Logotipo (1ª folha) */}
      {pagina === 0 && <CaixaLogo x={moldura.x + moldura.w - 64} y={moldura.y} w={64} logo={projeto.meta.dadosPrancha?.logo} />}

      {/* Condições de projeto + tração H dos cabos (uma vez, depois da tabela) */}
      {pg.condicoes && (
        <g data-camada="MF_CALC">
          <rect x={desenho.x} y={pg.condicoes.y} width={desenho.w} height={ALT_COND} fill="none" stroke="#000" strokeWidth={0.25} />
          <line x1={desenho.x + desenho.w * 0.68} y1={pg.condicoes.y} x2={desenho.x + desenho.w * 0.68} y2={pg.condicoes.y + ALT_COND} stroke="#000" strokeWidth={0.2} />
          <text x={desenho.x + 2} y={pg.condicoes.y + 5} fontSize={2.6} fontWeight="bold" fill="#000">CONDIÇÕES DE PROJETO</text>
          {(() => {
            let y = pg.condicoes.y + 9.5;
            const nos: JSX.Element[] = [];
            for (const n of notas) {
              for (const l of quebrarObservacao(n, 118, 3)) {
                nos.push(<text key={`${n}-${y}`} x={desenho.x + 2} y={y} fontSize={2} fill="#000">{l}</text>);
                y += 3.2;
              }
              y += 1;
            }
            return nos;
          })()}
          <text x={desenho.x + desenho.w * 0.68 + 2} y={pg.condicoes.y + 5} fontSize={2.6} fontWeight="bold" fill="#000">TRAÇÃO H DOS CABOS</text>
          {[...cabos].slice(0, 7).map(([c, h], i) => (
            <g key={c}>
              <text x={desenho.x + desenho.w * 0.68 + 2} y={pg.condicoes!.y + 10 + i * 3.6} fontSize={2.1} fill="#000">{c}</text>
              <text x={desenho.x + desenho.w - 2} y={pg.condicoes!.y + 10 + i * 3.6} fontSize={2.1} textAnchor="end" fill="#000">{`${Math.round(h)} daN`}</text>
            </g>
          ))}
        </g>
      )}

      <Carimbo x={carimbo.x} y={carimbo.y} w={carimbo.w} h={carimbo.h} projeto={projeto} escala={escala} folhaTxt={folhaTxt} />
    </svg>
  );
}
