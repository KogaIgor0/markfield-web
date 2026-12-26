import type { Ponto, Projeto } from "../domain/model";
import { ehTipoExistente } from "../domain/model";
import { quebrarObservacao } from "../domain/observacao";
import { ROTULO_CONDICAO } from "../domain/cabos";
import { CAPACIDADE_PADRAO_DAN, type EsforcoPoste, type RedeEsforcos } from "../domain/esforco";
import type { LayoutFolha, Regiao } from "../domain/prancha";
import { CaixaLogo, Carimbo } from "./CarimboPrancha";

/**
 * Folha de CÁLCULO — memória de cálculo dos esforços mecânicos nos postes.
 * Tabela (uma linha por poste novo, com cada lança e a resultante) + diagramas
 * vetoriais dos postes com estai. Pagina sozinha quando a tabela não cabe.
 */

const COL_FRAC = [0.07, 0.1, 0.34, 0.06, 0.06, 0.07, 0.1, 0.07, 0.13]; // poste, estrutura, lanças, Rx, Ry, R, direção, cap., resultado+estai
const ALT_TITULO = 14;
const ALT_CAB = 8;
const DIAG = 58; // lado de cada diagrama (mm)
const AZUL = "#1a4fd6";

export function cardeal(az: number): string {
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(az / 45) % 8];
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
}

/** Distribui linhas e diagramas em páginas (altura útil = área de desenho). */
export function paginarCalculo(projeto: Projeto, esforcos: RedeEsforcos | null, desenho: Regiao): Pagina[] {
  const itens = itensCalculo(projeto, esforcos);
  const paginas: Pagina[] = [{ linhas: [], diagramas: [] }];
  const limite = desenho.y + desenho.h;
  let y = desenho.y + ALT_TITULO + ALT_CAB;
  for (const it of itens) {
    const h = altLinha(it);
    if (y + h > limite) {
      paginas.push({ linhas: [], diagramas: [] });
      y = desenho.y + 8 + ALT_CAB;
    }
    paginas[paginas.length - 1].linhas.push({ it, y, h });
    y += h;
  }
  const diag = itens.filter(precisaDiagrama);
  if (diag.length) {
    const cols = Math.max(1, Math.floor(desenho.w / (DIAG + 2)));
    y += 6; // título da seção
    let col = 0;
    let yTopo = y + 6;
    for (const it of diag) {
      if (col === 0 && yTopo + DIAG > limite) {
        paginas.push({ linhas: [], diagramas: [] });
        yTopo = desenho.y + 14;
      }
      paginas[paginas.length - 1].diagramas.push({ it, x: desenho.x + col * (DIAG + 2), y: yTopo });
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
  layout, projeto, esforcos, rotulosEstrutura, escala, folhaTxt, paginas, pagina,
}: {
  layout: LayoutFolha;
  projeto: Projeto;
  esforcos: RedeEsforcos | null;
  rotulosEstrutura: Map<string, string>;
  escala: number;
  folhaTxt: string;
  paginas: Pagina[];
  pagina: number;
}) {
  const { W, H, moldura, desenho, painel, carimbo } = layout;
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
      <line data-camada="MF_MOLDURA" x1={painel.x} y1={moldura.y} x2={painel.x} y2={carimbo.y} stroke="#000" strokeWidth={0.3} />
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

      {/* Coluna direita: logotipo + condições de projeto */}
      <CaixaLogo x={painel.x} y={painel.y} w={painel.w} logo={projeto.meta.dadosPrancha?.logo} />
      <g data-camada="MF_LEGENDA">
        <text x={painel.x + 3} y={painel.y + 36} fontSize={2.8} fontWeight="bold" fill="#000">CONDIÇÕES DE PROJETO</text>
        {(() => {
          let y = painel.y + 41;
          const nos: JSX.Element[] = [];
          notas.forEach((n, i) => {
            for (const l of quebrarObservacao(n, 38, 6)) {
              nos.push(<text key={`${i}-${y}`} x={painel.x + 3} y={y} fontSize={2} fill="#000">{l}</text>);
              y += 3.2;
            }
            y += 1.6;
          });
          y += 3;
          nos.push(<text key="ct" x={painel.x + 3} y={y} fontSize={2.8} fontWeight="bold" fill="#000">TRAÇÃO H DOS CABOS</text>);
          y += 4.5;
          for (const [c, h] of cabos) {
            nos.push(<text key={`c-${c}`} x={painel.x + 3} y={y} fontSize={2.1} fill="#000">{c}</text>);
            nos.push(<text key={`h-${c}`} x={painel.x + painel.w - 3} y={y} fontSize={2.1} textAnchor="end" fill="#000">{`${Math.round(h)} daN`}</text>);
            y += 3.4;
          }
          return nos;
        })()}
      </g>

      <Carimbo x={carimbo.x} y={carimbo.y} w={carimbo.w} h={carimbo.h} projeto={projeto} escala={escala} folhaTxt={folhaTxt} />
    </svg>
  );
}
