import { BUILD } from "./config";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapCanvas, type Modo, type EstiloBase, type MapAlvo, type OvertureStats } from "./map/MapCanvas";
import { BarraFerramentas } from "./ui/BarraFerramentas";
import { SplashScreen } from "./ui/SplashScreen";
import { PACK_ELEKTRO } from "./packs/elektro";
import { verificarPadrao } from "./domain/padrao";
import { PainelPonto } from "./ui/PainelPonto";
import { PainelTrecho } from "./ui/PainelTrecho";
import { PainelLinha } from "./ui/PainelLinha";
import { ESTILOS_LINHA, acharLinha, adicionarMarcaCerca, editarMarcaCerca, removerMarcaCerca, adicionarLinhaLivre, editarCaminhoLinha, editarLinhaLivre, infoEstiloLinha, removerLinhaLivre } from "./domain/linhas";
import { importarKml, importarMkf, importarPacote, type RelatorioImport } from "./io/pacote";
import { parseKmlRede } from "./io/kmlRede";
import { mesclarProjetos, type RelatorioMerge } from "./domain/merge";
import { azimuteEntre, direcoesDePonto, ehErro, estenderPonto, inserirNoVao } from "./domain/inserir";
import { normalizarAzimute } from "./domain/esforco";
import { PainelInserir, type EspecInsercao } from "./ui/PainelInserir";
import { baixar, exportarMkf, nomeArquivoMkf } from "./io/exportar";
import { gerarDxfCadastro } from "./io/dxf";
import {
  acharPonto,
  acharTrecho,
  adicionarPonto,
  adicionarTrecho,
  caboHerdado,
  definirFonte,
  editarPonto,
  editarDadosPrancha,
  editarTrecho,
  mudarSituacaoTrecho,
  moverPonto,
  removerPonto,
  removerTrecho,
  type PatchPonto,
  type PatchTrecho,
} from "./domain/edicao";
import { modelarRede } from "./domain/rede";
import { classificarEstrutura, rotuloEstrutura, type EstruturaAtribuida } from "./domain/estrutura";
import { classificarEstruturaNua, rotuloEstruturaNua } from "./domain/estruturaNua";
import {
  modelarEsforcos,
  ROTULO_CONDICAO,
  CONDICAO_PADRAO,
  type CondicaoVento,
  type EsforcoPoste,
} from "./domain/esforco";
import { validarAmarracao, proporAmarracao, proporEstribos, LANCE_MAX_AMARRACAO_M } from "./domain/amarracao";
import { validarPararaios } from "./domain/validacoes";
import { resumoMateriais } from "./domain/materiais";
import { PainelMateriais } from "./ui/PainelMateriais";
import { PainelCamadas } from "./ui/PainelCamadas";
import { PainelRede } from "./ui/PainelRede";
import { PainelElementoExistente } from "./ui/PainelElementoExistente";
import { PranchaView } from "./ui/PranchaView";
import { NovoProjetoModal } from "./ui/NovoProjetoModal";
import { criarProjetoDeLevantamento, definirPacote, ehLevantamento, nomeTipoProjeto, semPacote, type PacoteProjeto } from "./domain/pacote";
import { BDGD_CAMADAS_PADRAO, type BdgdCarregamentoResultado } from "./map/bdgd";
import { corrigirElementoAreaBdgd } from "./domain/prancha";
import type { FeatureCollection } from "geojson";
import { comporEstrutura, separarEstrutura } from "./domain/estruturas-catalogo";
import {
  ajustarVao,
  comprimentoTrechoM,
  distanciaM,
  dividirVaos,
  infoVao,
  redividirVao,
  vaosLongos,
  VAO_MAXIMO_M,
} from "./domain/vaos";
import { ehTipoExistente } from "./domain/model";
import type { AreaBdgd, EstiloLinha, LatLng, PosteBdgd, Projeto, SegmentoMT, TipoPonto, TrafoExistente } from "./domain/model";
import { projetoVazio } from "./domain/model";
import { salvarProjetoDb, gerarDbId, type ProjetoArquivado } from "./db/projetosDb";
import { ProjetosModal } from "./ui/ProjetosModal";

/**
 * Shell do Markfield Web.
 *
 * Fase 2: além de importar (Fase 1), o projetista EDITA — seleciona, arrasta,
 * corrige a coordenada de forma exata, edita atributos, adiciona e remove pontos.
 * Toda mudança passa pelo motor de edição (domain/edicao.ts).
 */

interface Estado {
  projeto: Projeto | null;
  /** URLs de exibição das fotos. */
  imagens: Map<string, string>;
  /** Bytes das fotos, para reempacotar no `.mkf` ao salvar. */
  blobs: Map<string, Uint8Array>;
  relatorio: RelatorioImport | null;
}

const VAZIO: Estado = { projeto: null, imagens: new Map(), blobs: new Map(), relatorio: null };

/** Frase de resultado do merge, com o aviso de emenda (postes quase no mesmo lugar). */
function mensagemMerge(r: RelatorioMerge): string {
  const partes: string[] = [];
  partes.push(`+${r.pontosAdicionados} poste(s)`);
  if (r.trechosAdicionados) partes.push(`+${r.trechosAdicionados} trecho(s)`);
  if (r.fotosAdicionadas) partes.push(`+${r.fotosAdicionadas} foto(s)`);
  if (r.linhasAdicionadas) partes.push(`+${r.linhasAdicionadas} linha(s)`);
  let msg = `Mesclado${r.nomeIncorporado ? ` "${r.nomeIncorporado}"` : ""}: ${partes.join(", ")}.`;
  if (r.compartilhados) msg += ` ${r.compartilhados} elemento(s) em comum (mesmo arquivo continuado) — não duplicados.`;
  if (r.fotosRenomeadas) msg += ` ${r.fotosRenomeadas} foto(s) renomeada(s) por conflito de nome.`;
  if (r.duplicadasProximas.length) {
    const lista = r.duplicadasProximas
      .slice(0, 6)
      .map((d) => `P${d.numeroNovo ?? "?"}≈P${d.numeroBase ?? "?"} (${d.distanciaM.toFixed(1)} m)`)
      .join("; ");
    const extra = r.duplicadasProximas.length > 6 ? ` +${r.duplicadasProximas.length - 6}` : "";
    msg += ` ⚠️ ${r.duplicadasProximas.length} poste(s) quase no mesmo lugar (possível emenda das equipes): ${lista}${extra}. Revise e exclua o repetido, ou ligue os trechos.`;
  }
  return msg;
}

const TIPOS_ADD: { valor: TipoPonto; rotulo: string }[] = [
  { valor: "postePropostoo", rotulo: "Poste circular proposto" },
  { valor: "generico", rotulo: "Genérico" },
  { valor: "transformador", rotulo: "Transformador proposto" },
  { valor: "posteDuploTProposto", rotulo: "Poste duplo T proposto" },
  { valor: "chaveFusivelProposta", rotulo: "Chave fusível proposta" },
  { valor: "padraoEntrada", rotulo: "Padrão de entrada (cliente)" },
];

export function App() {
  const [estado, setEstado] = useState<Estado>(VAZIO);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [splash, setSplash] = useState(true);
  const [arrastando, setArrastando] = useState(false);
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [selecionadoTrechoId, setSelecionadoTrechoId] = useState<string | null>(null);
  // Ferramenta Linha (cerca, caminho, córrego…)
  const [selecionadaLinhaId, setSelecionadaLinhaId] = useState<string | null>(null);
  const [marcaCercaTipo, setMarcaCercaTipo] = useState<"seccionamento" | "aterramento" | null>(null);
  const [estiloLinhaNova, setEstiloLinhaNova] = useState<EstiloLinha>("cerca");
  const [rascunhoLinha, setRascunhoLinha] = useState<LatLng[]>([]);
  const [ligarDeId, setLigarDeId] = useState<string | null>(null);
  const [modo, setModo] = useState<Modo>("selecionar");
  const [chaveEnq, setChaveEnq] = useState(0);
  const [salvo, setSalvo] = useState(true);
  const [modoRede, setModoRede] = useState(false);
  // Ponto habilitado para arraste no mapa (modo "mover", deliberado).
  const [movendoId, setMovendoId] = useState<string | null>(null);
  // Ponto de campo com a coordenada temporariamente destravada (após confirmar).
  const [destravadoId, setDestravadoId] = useState<string | null>(null);
  // Poste de referência escolhido no modo "Inserir ponto medido" (E-04).
  const [inserirRefId, setInserirRefId] = useState<string | null>(null);
  // Aviso neutro e passageiro (ex.: resultado da divisão de vãos).
  const [mensagem, setMensagem] = useState<string | null>(null);
  // Condição de vento (B4): define a tração de projeto usada no esforço.
  const [condicaoVento, setCondicaoVento] = useState<CondicaoVento>(CONDICAO_PADRAO);
  // Régua de medição e visibilidade das fotos.
  const [medicao, setMedicao] = useState<LatLng[]>([]);
  const [mostrarFotos, setMostrarFotos] = useState(true);
  const [mostrarNumeros, setMostrarNumeros] = useState(true);
  const [mostrarMateriais, setMostrarMateriais] = useState(false);
  const [mostrarPrancha, setMostrarPrancha] = useState(false);
  const [mostrarCamadas, setMostrarCamadas] = useState(false);
  const [mostrarRede, setMostrarRede] = useState(false);
  const [novoProjetoAberto, setNovoProjetoAberto] = useState(false);
  /** "Deseja criar um projeto?" (levantamento do app) e classificação de arquivo sem tipo. */
  const [criarDeLevAberto, setCriarDeLevAberto] = useState(false);
  const [classificarAberto, setClassificarAberto] = useState(false);
  const [projetosAberto, setProjetosAberto] = useState(false);
  /** Id da entrada no IndexedDB correspondente ao projeto aberto (null = não registrado ainda). */
  const [dbId, setDbId] = useState<string | null>(null);
  const [camadasBdgdVisiveis, setCamadasBdgdVisiveis] = useState<Set<string>>(BDGD_CAMADAS_PADRAO);
  const [bdgdFonteId, setBdgdFonteId] = useState("elektro");
  const [carregandoBdgd, setCarregandoBdgd] = useState(false);
  const [bdgdCarregarTrigger, setBdgdCarregarTrigger] = useState(0);
  const [bdgdErro, setBdgdErro] = useState<string | null>(null);
  // KML de rede própria
  const [kmlRedeGeojson, setKmlRedeGeojson] = useState<GeoJSON.FeatureCollection | null>(null);
  const [_kmlRedeNome, setKmlRedeNome] = useState<string | undefined>(undefined);
  const [kmlRedeVisivel, setKmlRedeVisivel] = useState(true);
  // Seleção de área para captura BDGD da prancha
  const [modoSelecaoPrancha, setModoSelecaoPrancha] = useState(false);
  const [capturaBboxPrancha, setCapturaBboxPrancha] = useState<[number,number,number,number] | null>(null);
  /** Modo de desenho do bbox da AreaBdgd do projeto (clique+arrasto no mapa). */
  const [modoDesenharAreaBdgd, setModoDesenharAreaBdgd] = useState(false);
  /** Bbox desenhado aguardando confirmação do usuário (antes de persistir no projeto). */
  const [bboxPendente, setBboxPendente] = useState<NonNullable<AreaBdgd["bbox"]> | null>(null);
  /** Modo de inserção manual de elemento existente no mapa. */
  const [modoInserirExistente, setModoInserirExistente] = useState<"poste" | "trafo" | "segmento" | null>(null);
  const [, setBdgdCarregado] = useState(false); // (sem uso: a prancha não depende mais da BDGD)
  const [estiloBase, setEstiloBase] = useState<EstiloBase>("satellite");
  const [mostrarOverture, setMostrarOverture] = useState(false);
  const [statsOverture, setStatsOverture] = useState<OvertureStats | null>(null);
  const [voarPara, setVoarPara] = useState<MapAlvo | null>(null);
  const [trafosData, setTrafosData] = useState<FeatureCollection | null>(null);
  const [capturarContextoBdgdTrigger, setCapturarContextoBdgdTrigger] = useState(0);
  /** Elemento da snapshot (areaBdgd) clicado pelo usuário — poste ou trafo existente capturado. */
  const [selecionadoExistente, setSelecionadoExistente] = useState<{ tipo: "poste" | "trafo"; idx: number } | null>(null);
  /** True enquanto o usuário está a escolher a nova posição de um elemento existente no mapa. */
  const [modoMoverExistente, setModoMoverExistente] = useState(false);
  /** Elemento BDGD clicado pelo usuário para correção de coordenada. */
  const [bdgdSelecionado, setBdgdSelecionado] = useState<{ tipo: "poste" | "trafo"; wgs84: LatLng } | null>(null);
  /** True enquanto aguarda o usuário clicar no mapa para escolher a nova posição. */
  const [modoBdgdCorrigir, setModoBdgdCorrigir] = useState(false);
  /** Delta calculado aguardando confirmação do usuário antes de aplicar a todos. */
  const [bdgdDeltaPendente, setBdgdDeltaPendente] = useState<{
    dLat: number; dLng: number; distM: number;
  } | null>(null);
  /**
   * Último delta confirmado (sistemático) — passado ao MapCanvas para atualizar VISUALMENTE as sources BDGD.
   * seq incrementa a cada confirmação; dLat/dLng é o delta daquela correção específica.
   */
  const [bdgdDeltaAplicado, setBdgdDeltaAplicado] = useState<{
    dLat: number; dLng: number; seq: number;
  } | null>(null);
  /**
   * Lista de correções individuais de poste/trafo confirmadas — passada ao MapCanvas
   * para mover visualmente APENAS os elementos corrigidos um a um.
   */
  const [bdgdCorrecoesPostes, setBdgdCorrecoesPostes] = useState<
    Array<{ tipo: "poste" | "trafo"; original: LatLng; novo: LatLng }>
  >([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const mergeInputRef = useRef<HTMLInputElement>(null);
  const kmlInputRef = useRef<HTMLInputElement>(null);
  const imagensAntigas = useRef<Map<string, string>>(new Map());
  /** Handle do arquivo .mkf aberto via showSaveFilePicker — permite salvar no mesmo arquivo. */
  const fileHandleRef = useRef<FileSystemFileHandle | null>(null);

  const projeto = estado.projeto;
  const selecionado = projeto ? acharPonto(projeto, selecionadoId) : undefined;
  const selecionadoTrecho = projeto ? acharTrecho(projeto, selecionadoTrechoId) : undefined;
  const selecionadaLinha = projeto ? acharLinha(projeto, selecionadaLinhaId) : undefined;

  // Modelo de rede (B1): papéis, ângulos, rota — recomputado quando o projeto muda.
  const rede = useMemo(() => (projeto ? modelarRede(projeto) : null), [projeto]);
  const papeis = useMemo(() => {
    const m = new Map<string, string>();
    if (rede) for (const [id, pm] of rede.postes) m.set(id, pm.papel);
    return m;
  }, [rede]);
  const posteModelado = rede && selecionado ? rede.postes.get(selecionado.id) : undefined;

  // Ordem da rota (B1) por poste — usada pelo "inserir medido" pra saber o lado da carga.
  const ordemPorId = useMemo(() => {
    const m = new Map<string, number | undefined>();
    if (rede) for (const [id, pm] of rede.postes) m.set(id, pm.ordem);
    return m;
  }, [rede]);
  // Direções possíveis a partir do poste de referência (E-04).
  const direcoesInserir = useMemo(
    () => (projeto && inserirRefId ? direcoesDePonto(projeto, inserirRefId, ordemPorId) : null),
    [projeto, inserirRefId, ordemPorId],
  );
  const refInserir = projeto && inserirRefId ? acharPonto(projeto, inserirRefId) : undefined;

  // Guia visual de inserção: posição do ref + azimute de referência para deflexão.
  // Prioridade: (1) vizinho fonte, (2) oposto do vizinho carga, (3) único vizinho lateral.
  // Sem referência → azimuteFonte undefined → label mostra azimute absoluto.
  const inserirGuiaRef = useMemo(() => {
    if (modo !== "inserir" || !refInserir) return null;
    const vizinhos = direcoesInserir?.vizinhos ?? [];
    const fonteV = vizinhos.find((v) => v.sentido === "fonte");
    if (fonteV) {
      return { lngLat: [refInserir.wgs84.lng, refInserir.wgs84.lat] as [number, number], azimuteFonte: fonteV.azimuteGraus };
    }
    // Ponto de saída (sem fonte): usa o vizinho de carga como direção da rede.
    // azimuteFonte = oposto do carga → alinhamento (fonte+180) = direção do carga = reta da rede.
    const cargaV = vizinhos.find((v) => v.sentido === "carga");
    if (cargaV) {
      return { lngLat: [refInserir.wgs84.lng, refInserir.wgs84.lat] as [number, number], azimuteFonte: normalizarAzimute(cargaV.azimuteGraus + 180) };
    }
    // Único vizinho sem sentido definido (ordem desconhecida).
    if (vizinhos.length === 1) {
      return { lngLat: [refInserir.wgs84.lng, refInserir.wgs84.lat] as [number, number], azimuteFonte: vizinhos[0].azimuteGraus };
    }
    return { lngLat: [refInserir.wgs84.lng, refInserir.wgs84.lat] as [number, number], azimuteFonte: undefined };
  }, [modo, refInserir, direcoesInserir]);

  // Estruturas (B3): código por poste — rede compacta (CE) ou nua (N).
  const estruturas = useMemo(() => {
    const m = new Map<string, EstruturaAtribuida>();
    if (rede && projeto) {
      const isNua = projeto.meta.tipoRede === "nua";
      for (const p of projeto.pontos) {
        if (ehTipoExistente(p.tipo)) continue; // rede existente não recebe estrutura de projeto
        const pmod = rede.postes.get(p.id);
        if (pmod) {
          m.set(p.id, isNua ? classificarEstruturaNua(pmod, p) : classificarEstrutura(pmod, p));
        }
      }
    }
    return m;
  }, [rede, projeto]);
  const rotulosEstrutura = useMemo(() => {
    const m = new Map<string, string>();
    const isNua = projeto?.meta.tipoRede === "nua";
    for (const [id, e] of estruturas) {
      const r = isNua ? rotuloEstruturaNua(e) : rotuloEstrutura(e);
      if (r) m.set(id, r);
    }
    return m;
  }, [estruturas, projeto?.meta.tipoRede]);
  const resumoEstrutura = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of estruturas.values()) {
      if (!e.codigo) continue;
      m.set(e.codigo, (m.get(e.codigo) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [estruturas]);
  const estruturaSel = selecionado ? estruturas.get(selecionado.id) : undefined;

  // Esforço + estai (B4): resultante por poste e onde entra estai.
  const esforcos = useMemo(
    () => (projeto ? modelarEsforcos(projeto, { condicao: condicaoVento }) : null),
    [projeto, condicaoVento],
  );
  const estaiIds = useMemo(() => {
    const s = new Set<string>();
    if (esforcos) for (const [id, e] of esforcos.postes) if (e.pendente) s.add(id);
    return s;
  }, [esforcos]);
  const estaiInstaladoIds = useMemo(() => {
    const s = new Set<string>();
    if (esforcos) for (const [id, e] of esforcos.postes) if (e.precisaEstai && e.estais.length > 0) s.add(id);
    return s;
  }, [esforcos]);
  // Segmentos dos estais (poste → âncora) — um por estai instalado (E-01: pode ter vários).
  const estais = useMemo(() => {
    const arr: { de: LatLng; ate: LatLng }[] = [];
    if (esforcos && projeto) {
      for (const p of projeto.pontos) {
        const e = esforcos.postes.get(p.id);
        if (e) for (const es of e.estais) arr.push({ de: p.wgs84, ate: es.ate });
      }
    }
    return arr;
  }, [esforcos, projeto]);
  const esforcoSel: EsforcoPoste | undefined =
    esforcos && selecionado ? esforcos.postes.get(selecionado.id) : undefined;

  // Validação de amarração (CE4 a cada 500 m).
  const lancesLongos = useMemo(
    () => (projeto && rede ? validarAmarracao(projeto, estruturas, rede) : []),
    [projeto, estruturas, rede],
  );
  // Sugestão automática de CE4 (E-01/A): onde a norma pede amarração.
  const sugestoesCE4 = useMemo(
    () => (projeto && rede ? proporAmarracao(projeto, estruturas, rede) : []),
    [projeto, estruturas, rede],
  );
  const sugCE4Ids = useMemo(() => new Set(sugestoesCE4.map((s) => s.pontoId)), [sugestoesCE4]);
  // Validadores normativos (avisos): para-raios (6.21.2) e estribo 300 m (6.15.2).
  const pararaios = useMemo(
    () => (projeto && rede ? validarPararaios(projeto, rede, estruturas) : []),
    [projeto, rede, estruturas],
  );
  const estribos = useMemo(
    () => (projeto && rede ? proporEstribos(projeto, estruturas, rede) : []),
    [projeto, estruturas, rede],
  );
  const estribosIds = useMemo(() => new Set(estribos.map((s) => s.pontoId)), [estribos]);
  const confirmadosIds = useMemo(
    () => new Set(projeto?.pontos.filter((p) => p.estriboEspera).map((p) => p.id) ?? []),
    [projeto],
  );
  const estribosPendentes = useMemo(
    () => estribos.filter((s) => !confirmadosIds.has(s.pontoId)),
    [estribos, confirmadosIds],
  );
  // Quantitativo de materiais (B5).
  const materiais = useMemo(
    () => (projeto ? resumoMateriais(projeto, estruturas, esforcos, estribos.length) : null),
    [projeto, estruturas, esforcos, estribos],
  );

  // Comprimento total da régua de medição (m, em UTM).
  const medicaoTotalM = useMemo(() => {
    let s = 0;
    for (let i = 1; i < medicao.length; i++) s += distanciaM(medicao[i - 1], medicao[i]);
    return s;
  }, [medicao]);
  const emMedir = modo === "medir";

  // Vãos crus acima do máximo (B2): a primeira divisão econômica (100 m).
  const longos = useMemo(() => (projeto ? vaosLongos(projeto) : []), [projeto]);
  const compTrecho =
    projeto && selecionadoTrecho ? comprimentoTrechoM(projeto, selecionadoTrecho) : null;
  const vaoInfo =
    projeto && selecionadoTrecho ? infoVao(projeto, selecionadoTrecho.id) : null;

  // Seleção de ponto e de trecho são mutuamente exclusivas. Trocar de seleção
  // sempre RETRAVA: sai do modo mover e re-tranca coordenada de campo.
  const selecionarPonto = useCallback((id: string | null) => {
    setSelecionadoId(id);
    if (id) { setSelecionadoTrechoId(null); setSelecionadaLinhaId(null); }
    setMovendoId(null);
    setDestravadoId(null);
  }, []);
  const selecionarTrecho = useCallback((id: string | null) => {
    setSelecionadoTrechoId(id);
    if (id) { setSelecionadoId(null); setSelecionadaLinhaId(null); }
  }, []);

  const onToggleCamada = useCallback((id: string) => {
    setCamadasBdgdVisiveis((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const onCarregarBdgd = useCallback(() => {
    setCarregandoBdgd(true);
    setBdgdErro(null);
    setBdgdCarregarTrigger((t) => t + 1);
    setTrafosData(null);
  }, []);

  const onAbrirKmlRede = useCallback(async (file: File) => {
    try {
      const resultado = await parseKmlRede(file);
      setKmlRedeGeojson(resultado.geojson);
      setKmlRedeNome(resultado.nomeArquivo);
      setKmlRedeVisivel(true);
    } catch (err) {
      alert(`Erro ao abrir ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  const onBdgdCarregado = useCallback((resultado: BdgdCarregamentoResultado) => {
    setCarregandoBdgd(false);
    if (!resultado.ok) {
      setBdgdErro(resultado.erro ?? "Erro ao carregar BDGD.");
    } else {
      setBdgdCarregado(true);
      // Captura contexto BDGD assim que carrega — enquanto o mapa está visível
      // e as tiles acabaram de renderizar. Isso garante que ao abrir a prancha
      // o dado já está disponível, sem depender do queryRenderedFeatures no momento
      // em que a prancha cobre o mapa.
      setCapturarContextoBdgdTrigger((v) => v + 1);
    }
  }, []);

  /** Bbox confirmado pelo usuário para filtrar a captura BDGD da prancha. */
  const onBboxPranchaConfirmado = useCallback((bbox: [number,number,number,number]) => {
    setCapturaBboxPrancha(bbox);
    setModoSelecaoPrancha(false);
    setCapturarContextoBdgdTrigger((v) => v + 1);
    // Abre a prancha depois da captura
    setSelecionadoId(null);
    setSelecionadoTrechoId(null);
    setMostrarMateriais(false);
    setMostrarPrancha(true);
  }, []);

  const atualizar = useCallback((novo: Projeto) => {
    setEstado((e) => ({ ...e, projeto: novo }));
    setSalvo(false);
  }, []);

  // ── Ferramenta Linha (cerca, caminho, córrego…) ─────────────────────────
  const aoPontoLinha = useCallback((p: LatLng) => {
    setRascunhoLinha((r) => [...r, p]);
  }, []);
  const concluirLinha = useCallback(() => {
    if (!projeto) return;
    const r = adicionarLinhaLivre(projeto, rascunhoLinha, estiloLinhaNova);
    setRascunhoLinha([]);
    if (!r) return; // menos de 2 vértices distintos: descarta
    atualizar(r.projeto);
    setModo("selecionar");
    setSelecionadoId(null);
    setSelecionadoTrechoId(null);
    setSelecionadaLinhaId(r.id);
  }, [projeto, rascunhoLinha, estiloLinhaNova, atualizar]);

  // Enter conclui; Backspace desfaz o último vértice (só no modo Linha).
  useEffect(() => {
    if (modo !== "linha") return;
    const onKey = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName)) return;
      if (e.key === "Enter") { e.preventDefault(); concluirLinha(); }
      else if (e.key === "Backspace") { e.preventDefault(); setRascunhoLinha((r) => r.slice(0, -1)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modo, concluirLinha]);
  // Saiu do modo Linha: descarta o traçado em andamento.
  useEffect(() => {
    if (modo !== "linha") setRascunhoLinha([]);
  }, [modo]);

  // ── Correção de coordenada BDGD ──────────────────────────────────────────

  /**
   * Quando BDGD é capturado pelo mapa, persiste no projeto (.mkf) como areaBdgd.
   * Permite restaurar os dados ao reabrir o arquivo sem recapturar.
   */
  const onAreaBdgdCapturada = useCallback((area: AreaBdgd) => {
    if (projeto) atualizar({ ...projeto, areaBdgd: area });
  }, [projeto, atualizar]);

  /**
   * Usuário definiu o bbox da área do projeto arrastando no mapa.
   * Preserva postes/segmentos/trafos existentes; atualiza só o bbox.
   * Em seguida dispara captura BDGD para popular o restante da área.
   */
  const onAreaBdgdBboxDefinido = useCallback((bbox: NonNullable<AreaBdgd["bbox"]>) => {
    setModoDesenharAreaBdgd(false);
    // Aguarda confirmação do usuário antes de persistir
    setBboxPendente(bbox);
  }, []);

  /** Confirma o bbox pendente: persiste no projeto e dispara captura BDGD. */
  const onConfirmarAreaBdgd = useCallback(() => {
    if (!projeto || !bboxPendente) return;
    setBboxPendente(null);
    const existente = projeto.areaBdgd;
    const novaArea: AreaBdgd = {
      bbox: bboxPendente,
      postesBdgd: existente?.postesBdgd ?? [],
      segmentosMT: existente?.segmentosMT ?? [],
      trafos: existente?.trafos ?? [],
    };
    atualizar({ ...projeto, areaBdgd: novaArea });
    // Dispara captura BDGD imediatamente (tiles já carregados na tela)
    setCapturarContextoBdgdTrigger((v) => v + 1);
  }, [projeto, bboxPendente, atualizar]);

  /** Descarta o bbox pendente e volta ao modo de desenho. */
  const onRedesenharAreaBdgd = useCallback(() => {
    setBboxPendente(null);
    setModoDesenharAreaBdgd(true);
  }, []);

  // ── Inserção manual de elementos existentes ─────────────────────────────

  const onInserirPosteExistente = useCallback((wgs84: LatLng) => {
    if (!projeto) return;
    const area = projeto.areaBdgd ?? { postesBdgd: [], segmentosMT: [], trafos: [] };
    const novo: PosteBdgd = { wgs84, manual: true };
    atualizar({ ...projeto, areaBdgd: { ...area, postesBdgd: [...area.postesBdgd, novo] } });
  }, [projeto, atualizar]);

  const onInserirTrafoExistente = useCallback((wgs84: LatLng) => {
    if (!projeto) return;
    const area = projeto.areaBdgd ?? { postesBdgd: [], segmentosMT: [], trafos: [] };
    const novo: TrafoExistente = { wgs84, manual: true };
    atualizar({ ...projeto, areaBdgd: { ...area, trafos: [...area.trafos, novo] } });
  }, [projeto, atualizar]);

  const onInserirSegmentoExistente = useCallback((de: LatLng, ate: LatLng) => {
    if (!projeto) return;
    const area = projeto.areaBdgd ?? { postesBdgd: [], segmentosMT: [], trafos: [] };
    const novo: SegmentoMT = { de, ate, manual: true };
    atualizar({ ...projeto, areaBdgd: { ...area, segmentosMT: [...area.segmentosMT, novo] } });
  }, [projeto, atualizar]);

  // ── Elemento existente da snapshot (areaBdgd) ───────────────────────────

  const onSelecionarPosteExistente = useCallback((idx: number, _wgs84: LatLng) => {
    console.log("[app] onSelecionarPosteExistente chamado", { idx });
    if (modo === "inserir") return; // modo inserir medido tem prioridade
    setSelecionadoExistente({ tipo: "poste", idx });
    setModoMoverExistente(false);
    // Fecha painéis de projeto para não sobrepor
    setSelecionadoId(null);
    setSelecionadoTrechoId(null);
    // Cancela fluxo BDGD caso ambos os handlers disparassem no mesmo clique
    setBdgdSelecionado(null);
    setBdgdDeltaPendente(null);
    setModoBdgdCorrigir(false);
  }, [modo]);

  const onSelecionarTrafoExistente = useCallback((idx: number, _wgs84: LatLng) => {
    if (modo === "inserir") return; // modo inserir medido tem prioridade
    setSelecionadoExistente({ tipo: "trafo", idx });
    setModoMoverExistente(false);
    setSelecionadoId(null);
    setSelecionadoTrechoId(null);
    // Cancela fluxo BDGD caso ambos os handlers disparassem no mesmo clique
    setBdgdSelecionado(null);
    setBdgdDeltaPendente(null);
    setModoBdgdCorrigir(false);
  }, [modo]);

  /** Move o elemento selecionado (poste ou trafo) para a posição clicada no mapa. */
  const onMoverElementoExistente = useCallback((wgs84: LatLng) => {
    if (!projeto?.areaBdgd || !selecionadoExistente) return;
    const area = projeto.areaBdgd;
    if (selecionadoExistente.tipo === "poste") {
      const postes = area.postesBdgd.map((p, i) =>
        i === selecionadoExistente.idx ? { ...p, wgs84 } : p
      );
      atualizar({ ...projeto, areaBdgd: { ...area, postesBdgd: postes } });
    } else {
      const trafos = area.trafos.map((t, i) =>
        i === selecionadoExistente.idx ? { ...t, wgs84 } : t
      );
      atualizar({ ...projeto, areaBdgd: { ...area, trafos } });
    }
    setModoMoverExistente(false);
  }, [projeto, selecionadoExistente, atualizar]);

  /** Exclui o elemento existente selecionado da areaBdgd. */
  const onExcluirExistente = useCallback(() => {
    if (!projeto?.areaBdgd || !selecionadoExistente) return;
    const area = projeto.areaBdgd;
    if (selecionadoExistente.tipo === "poste") {
      const postes = area.postesBdgd.filter((_, i) => i !== selecionadoExistente.idx);
      atualizar({ ...projeto, areaBdgd: { ...area, postesBdgd: postes } });
    } else {
      const trafos = area.trafos.filter((_, i) => i !== selecionadoExistente.idx);
      atualizar({ ...projeto, areaBdgd: { ...area, trafos } });
    }
    setSelecionadoExistente(null);
    setModoMoverExistente(false);
  }, [projeto, selecionadoExistente, atualizar]);

  /** Cria um ponto de projeto (postePropostoo) na posição do elemento existente. */
  const onAdicionarPontoAquiExistente = useCallback(() => {
    if (!projeto?.areaBdgd || !selecionadoExistente) return;
    const area = projeto.areaBdgd;
    let wgs84: LatLng | undefined;
    if (selecionadoExistente.tipo === "poste") {
      wgs84 = area.postesBdgd[selecionadoExistente.idx]?.wgs84;
    } else {
      wgs84 = area.trafos[selecionadoExistente.idx]?.wgs84;
    }
    if (!wgs84) return;
    const { projeto: novo, id } = adicionarPonto(projeto, "postePropostoo", wgs84);
    atualizar(novo);
    setSelecionadoExistente(null);
    selecionarPonto(id);
    setMensagem("Ponto de projeto criado na posição do elemento existente — agora você pode ligar rede a partir daqui.");
  }, [projeto, selecionadoExistente, atualizar, selecionarPonto]);

  // ─────────────────────────────────────────────────────────────────────────

  /** Usuário clicou em um poste ou trafo BDGD no mapa → entra no fluxo de correção. */
  const onBdgdElementoClicado = useCallback((tipo: "poste" | "trafo", wgs84: LatLng) => {
    if (!projeto?.areaBdgd) return; // sem área BDGD, nada a corrigir
    if (modo === "inserir") return; // inserção de ponto medido tem prioridade
    setBdgdSelecionado({ tipo, wgs84 });
    setBdgdDeltaPendente(null);
    setModoBdgdCorrigir(false);
  }, [projeto?.areaBdgd, modo]);

  /** Usuário clicou em "Corrigir coordenada" → entra no modo aguardar clique no mapa. */
  const onIniciarCorrecaoBdgd = useCallback(() => {
    setModoBdgdCorrigir(true);
    setBdgdDeltaPendente(null);
  }, []);

  /** Cancela qualquer fase do fluxo de correção BDGD. */
  const onCancelarBdgd = useCallback(() => {
    setBdgdSelecionado(null);
    setModoBdgdCorrigir(false);
    setBdgdDeltaPendente(null);
  }, []);

  /** Usuário clicou no mapa durante o modo correção → calcula delta e pede confirmação. */
  const onCorrigirPosicaoEscolhida = useCallback((wgs84novo: LatLng) => {
    if (!bdgdSelecionado) return;
    setModoBdgdCorrigir(false);
    const dLat = wgs84novo.lat - bdgdSelecionado.wgs84.lat;
    const dLng = wgs84novo.lng - bdgdSelecionado.wgs84.lng;
    const distM = distanciaM(bdgdSelecionado.wgs84, wgs84novo);
    setBdgdDeltaPendente({ dLat, dLng, distM });
  }, [bdgdSelecionado]);

  /** Corrige APENAS o elemento BDGD clicado (sem deslocar os demais). */
  const onConfirmarSoEste = useCallback(() => {
    if (!bdgdDeltaPendente || !projeto?.areaBdgd || !bdgdSelecionado) return;
    const wgs84Original = bdgdSelecionado.wgs84;
    const wgs84Novo: LatLng = {
      lat: wgs84Original.lat + bdgdDeltaPendente.dLat,
      lng: wgs84Original.lng + bdgdDeltaPendente.dLng,
    };
    const areaCorrigida = corrigirElementoAreaBdgd(
      projeto.areaBdgd,
      bdgdSelecionado.tipo,
      wgs84Original,
      wgs84Novo,
    );
    atualizar({ ...projeto, areaBdgd: areaCorrigida });
    // Atualização visual: só este elemento
    setBdgdCorrecoesPostes((prev) => [
      ...prev,
      { tipo: bdgdSelecionado.tipo, original: wgs84Original, novo: wgs84Novo },
    ]);
    setBdgdSelecionado(null);
    setBdgdDeltaPendente(null);
  }, [bdgdDeltaPendente, projeto, bdgdSelecionado, atualizar]);

  // ─────────────────────────────────────────────────────────────────────────

  /** Ponto de derivação (ehFonte=true) — base de busca da rede existente na prancha. */
  const wgs84Derivacao = useMemo(
    () => projeto?.pontos.find((p) => p.ehFonte)?.wgs84 ?? null,
    [projeto],
  );

  const abrir = useCallback(async (arquivo: File) => {
    setErro(null);
    setCarregando(true);
    try {
      const nome = arquivo.name.toLowerCase();
      // Para .mkf guardamos o blob original para registrar no histórico.
      const mkfBlobParaDb: Blob | null = nome.endsWith(".mkf") ? arquivo : null;
      const resultado = nome.endsWith(".mkf")
        ? await importarMkf(await arquivo.arrayBuffer())
        : nome.endsWith(".zip")
          ? await importarPacote(await arquivo.arrayBuffer())
          : importarKml(await arquivo.text());

      // Abre um arquivo diferente — descarta handle anterior.
      fileHandleRef.current = null;
      // Cria as URLs de exibição a partir dos bytes; revoga as anteriores.
      for (const url of imagensAntigas.current.values()) URL.revokeObjectURL(url);
      const urls = new Map<string, string>();
      for (const [chave, bytes] of resultado.imagens) {
        // cast: lib.dom recente estreita BlobPart de um jeito que rejeita
        // Uint8Array<ArrayBufferLike>; os bytes são um ArrayBufferView válido.
        const parte = bytes as unknown as BlobPart;
        urls.set(chave, URL.createObjectURL(new Blob([parte], { type: "image/jpeg" })));
      }
      imagensAntigas.current = urls;

      setEstado({
        projeto: resultado.projeto,
        imagens: urls,
        blobs: resultado.imagens,
        relatorio: resultado.relatorio,
      });
      // Levantamento do app: pergunta "Deseja criar um projeto?".
      setCriarDeLevAberto(ehLevantamento(resultado.projeto));
      setSelecionadoId(null);
      setSelecionadoTrechoId(null);
      setLigarDeId(null);
      setMovendoId(null);
      setDestravadoId(null);
      setMensagem(null);
      setMedicao([]);
      setModo("selecionar");
      setChaveEnq((c) => c + 1);
      setSalvo(true);
      // areaBdgd já vem dentro de resultado.projeto (campo nativo do Projeto).
      onCancelarBdgd();
      // Registra no histórico (só para .mkf; KML/ZIP ficam no histórico após o 1º "Salvar").
      if (mkfBlobParaDb) {
        const newDbId = gerarDbId();
        setDbId(newDbId);
        salvarProjetoDb({
          dbId: newDbId,
          nome: resultado.projeto.meta.nome,
          distribuidoraId: bdgdFonteId,
          atualizadoEm: new Date().toISOString(),
          pontos: resultado.projeto.pontos.length,
          trechos: resultado.projeto.trechos.length,
          mkfBlob: mkfBlobParaDb,
        }).catch(() => {});
      } else {
        setDbId(null);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao ler o arquivo.");
    } finally {
      setCarregando(false);
    }
  }, [bdgdFonteId]);

  // Nível 2 da conexão APP↔Web: mescla um segundo .mkf (outra equipe/dia) no
  // projeto aberto. Identidade por id — ver domain/merge.ts.
  const mesclar = useCallback(
    async (arquivo: File) => {
      if (!projeto) return;
      setErro(null);
      setCarregando(true);
      try {
        const nome = arquivo.name.toLowerCase();
        if (!nome.endsWith(".mkf")) {
          throw new Error("Para mesclar, use um arquivo .mkf (o formato com ids estáveis).");
        }
        const inc = await importarMkf(await arquivo.arrayBuffer());
        const { projeto: merged, imagens: blobsMerged, relatorio } = mesclarProjetos(
          projeto,
          inc.projeto,
          { imagensBase: estado.blobs, imagensNovo: inc.imagens },
        );

        // Recria as URLs de exibição a partir dos blobs unificados.
        for (const url of imagensAntigas.current.values()) URL.revokeObjectURL(url);
        const urls = new Map<string, string>();
        for (const [chave, bytes] of blobsMerged) {
          const parte = bytes as unknown as BlobPart;
          urls.set(chave, URL.createObjectURL(new Blob([parte], { type: "image/jpeg" })));
        }
        imagensAntigas.current = urls;

        setEstado((e) => ({
          ...e,
          projeto: merged,
          imagens: urls,
          blobs: blobsMerged,
          // Atualiza os contadores do cabeçalho para o total mesclado.
          relatorio: e.relatorio
            ? {
                ...e.relatorio,
                pontos: merged.pontos.length,
                trechos: merged.trechos.length,
                linhasLivres: merged.linhasLivres.length,
                fotos: merged.fotos.length,
              }
            : e.relatorio,
        }));
        setSalvo(false);
        setSelecionadoId(null);
        setSelecionadoTrechoId(null);
        setChaveEnq((c) => c + 1); // reenquadra para mostrar o todo mesclado
        setMensagem(mensagemMerge(relatorio));
      } catch (e) {
        setErro(e instanceof Error ? e.message : "Falha ao mesclar o .mkf.");
      } finally {
        setCarregando(false);
      }
    },
    [projeto, estado.blobs],
  );

  /** Abre um projeto do histórico local (IndexedDB). */
  const abrirDeDb = useCallback(async (entry: ProjetoArquivado) => {
    setProjetosAberto(false);
    setErro(null);
    setCarregando(true);
    try {
      const resultado = await importarMkf(await entry.mkfBlob.arrayBuffer());
      fileHandleRef.current = null; // novo projeto — handle anterior não se aplica
      for (const url of imagensAntigas.current.values()) URL.revokeObjectURL(url);
      const urls = new Map<string, string>();
      for (const [chave, bytes] of resultado.imagens) {
        const parte = bytes as unknown as BlobPart;
        urls.set(chave, URL.createObjectURL(new Blob([parte], { type: "image/jpeg" })));
      }
      imagensAntigas.current = urls;
      setEstado({
        projeto: resultado.projeto,
        imagens: urls,
        blobs: resultado.imagens,
        relatorio: resultado.relatorio,
      });
      setDbId(entry.dbId);
      setBdgdFonteId(entry.distribuidoraId);
      setCriarDeLevAberto(ehLevantamento(resultado.projeto));
      setSelecionadoId(null);
      setSelecionadoTrechoId(null);
      setLigarDeId(null);
      setMovendoId(null);
      setDestravadoId(null);
      setMensagem(null);
      setMedicao([]);
      setModo("selecionar");
      setChaveEnq((c) => c + 1);
      setSalvo(true);
      // areaBdgd já vem dentro de resultado.projeto (campo nativo do Projeto).
      onCancelarBdgd();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao abrir o projeto do histórico.");
    } finally {
      setCarregando(false);
    }
  }, [onCancelarBdgd]);

  /** Fecha o projeto aberto, voltando ao estado vazio. */
  const fecharProjeto = useCallback(() => {
    if (!salvo && !window.confirm("Há alterações não salvas. Fechar mesmo assim?")) return;
    for (const url of imagensAntigas.current.values()) URL.revokeObjectURL(url);
    imagensAntigas.current = new Map();
    fileHandleRef.current = null;
    setEstado(VAZIO);
    setDbId(null);
    setSalvo(true);
    setSelecionadoId(null);
    setSelecionadoTrechoId(null);
    setLigarDeId(null);
    setMovendoId(null);
    setDestravadoId(null);
    setMensagem(null);
    setMedicao([]);
    setModo("selecionar");
    setChaveEnq((c) => c + 1);
    setBdgdDeltaAplicado(null);
    setBdgdCorrecoesPostes([]);
    onCancelarBdgd();
  }, [salvo, onCancelarBdgd]);

  const salvar = useCallback(async () => {
    if (!projeto) return;
    try {
      // areaBdgd já faz parte de projeto (campo nativo) — exportarMkf serializa tudo.
      const blob = await exportarMkf(projeto, estado.blobs);
      const nome = nomeArquivoMkf(projeto);

      // Tenta usar File System Access API para salvar no mesmo arquivo.
      if ("showSaveFilePicker" in window) {
        try {
          if (!fileHandleRef.current) {
            fileHandleRef.current = await (window as unknown as {
              showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandle>;
            }).showSaveFilePicker({
              suggestedName: nome,
              types: [{ description: "MarkField", accept: { "application/zip": [".mkf"] } }],
            });
          }
          const writable = await fileHandleRef.current.createWritable();
          await writable.write(blob);
          await writable.close();
        } catch (fsErr) {
          // Usuário cancelou o picker ou API recusou → fallback para download.
          if ((fsErr as DOMException).name === "AbortError") return; // cancelamento: não salvar
          fileHandleRef.current = null;
          baixar(blob, nome);
        }
      } else {
        // Navegador não suporta File System Access — download tradicional.
        baixar(blob, nome);
      }

      setSalvo(true);
      // Salva/atualiza no histórico local (IndexedDB) — não fatal se falhar.
      const id = dbId ?? (() => { const n = gerarDbId(); setDbId(n); return n; })();
      salvarProjetoDb({
        dbId: id,
        nome: projeto.meta.nome,
        distribuidoraId: bdgdFonteId,
        atualizadoEm: new Date().toISOString(),
        pontos: projeto.pontos.length,
        trechos: projeto.trechos.length,
        mkfBlob: blob,
      }).catch(() => {});
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao salvar o .mkf.");
    }
  }, [projeto, estado.blobs, dbId, bdgdFonteId]);

  /**
   * Cria um projeto novo, pede ao usuário onde salvar o .mkf (File System
   * Access API) e só então define o state. Assim o arquivo está ancorado ao
   * disco desde o primeiro momento.  Se o navegador não suportar a API
   * (Firefox) faz download imediato e segue normalmente.
   */
  const criarESalvar = useCallback(async (nome: string, distribuidoraId: string, pacote: PacoteProjeto) => {
    const proj = definirPacote(projetoVazio(nome), pacote);
    const blobs: Map<string, Uint8Array> = new Map();

    try {
      const blob = await exportarMkf(proj, blobs);
      const nomeArq = nomeArquivoMkf(proj);
      let handle: FileSystemFileHandle | null = null;

      if ("showSaveFilePicker" in window) {
        try {
          handle = await (window as unknown as {
            showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandle>;
          }).showSaveFilePicker({
            suggestedName: nomeArq,
            types: [{ description: "MarkField", accept: { "application/zip": [".mkf"] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
        } catch (fsErr) {
          if ((fsErr as DOMException).name === "AbortError") return; // usuário cancelou — não cria
          handle = null;
          baixar(blob, nomeArq); // fallback download
        }
      } else {
        baixar(blob, nomeArq);
      }

      // Registra no histórico (IndexedDB)
      const newDbId = gerarDbId();
      salvarProjetoDb({
        dbId: newDbId,
        nome: proj.meta.nome,
        distribuidoraId,
        atualizadoEm: new Date().toISOString(),
        pontos: 0,
        trechos: 0,
        mkfBlob: blob,
      }).catch(() => {});

      // Aplica state — agora que o arquivo já está salvo
      fileHandleRef.current = handle;
      setEstado({ projeto: proj, imagens: new Map(), blobs, relatorio: null });
      setBdgdFonteId(distribuidoraId);
      setDbId(newDbId);
      setSalvo(true);
      setNovoProjetoAberto(false);
      setModoDesenharAreaBdgd(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao criar o projeto.");
    }
  }, []);

  /** "Deseja criar projeto?": cria o projeto como CÓPIA do levantamento (que fica intacto). */
  const criarProjetoDoLevantamento = useCallback(
    (nome: string, pacote: PacoteProjeto) => {
      if (!projeto) return;
      const novo = criarProjetoDeLevantamento(projeto, { nome, pacote });
      // Projeto novo: não herda o arquivo nem a entrada do histórico do levantamento.
      fileHandleRef.current = null;
      setDbId(null);
      setEstado((e) => ({ ...e, projeto: novo }));
      setSalvo(false);
      setCriarDeLevAberto(false);
      setSelecionadoId(null);
      setSelecionadoTrechoId(null);
      setMensagem(`Projeto "${nome}" criado a partir do levantamento. Clique em Salvar para guardá-lo (o levantamento original não foi alterado).`);
    },
    [projeto],
  );

  /** Arquivo sem concessionária/tipo (antigo, KML…): grava a escolha no próprio projeto. */
  const classificarProjeto = useCallback(
    (_nome: string, pacote: PacoteProjeto) => {
      if (!projeto) return;
      atualizar(definirPacote(projeto, pacote));
      setClassificarAberto(false);
    },
    [projeto, atualizar],
  );

  const exportarDxf = useCallback(() => {
    if (!projeto) return;
    try {
      const dxf = gerarDxfCadastro(projeto);
      const base = (projeto.meta.nome || "projeto").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_-]+/g, "_");
      baixar(new Blob([dxf], { type: "application/dxf" }), `${base}-cadastro.dxf`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao exportar o DXF.");
    }
  }, [projeto]);

  // Primeira divisão econômica: posta os vãos crus acima de 100 m. Não mexe nos
  // vãos já divididos/ajustados — o refino é por trecho (abaixo).
  const dividir = useCallback(() => {
    if (!projeto) return;
    const { projeto: novo, postesAdicionados } = dividirVaos(projeto);
    atualizar(novo);
    setSelecionadoTrechoId(null);
    setMensagem(
      `Vãos longos postados em ≤ ${VAO_MAXIMO_M} m (${postesAdicionados} poste(s)). Para ajustar um trecho, selecione-o no mapa.`,
    );
  }, [projeto, atualizar]);

  // Ajuste fino de UM vão (poste a mais/menos onde houve interferência).
  const ajustarVaoSel = useCallback(
    (delta: number) => {
      if (!projeto || !selecionadoTrechoId) return;
      const r = ajustarVao(projeto, selecionadoTrechoId, delta);
      if (!r) return;
      atualizar(r.projeto);
      setSelecionadoTrechoId(r.trechoSelId); // mantém o vão selecionado
      setMensagem(`Vão agora com ${r.vaos} trecho(s) de ~${r.subVaoM.toFixed(0)} m.`);
    },
    [projeto, selecionadoTrechoId, atualizar],
  );

  // Redivide SÓ o vão selecionado num alvo (m) — cada trecho tem seu terreno.
  const redividirVaoSel = useCallback(
    (alvoM: number) => {
      if (!projeto || !selecionadoTrechoId) return;
      const r = redividirVao(projeto, selecionadoTrechoId, alvoM);
      if (!r) return;
      atualizar(r.projeto);
      setSelecionadoTrechoId(r.trechoSelId);
      setMensagem(`Este vão: ${r.vaos} trecho(s) de ~${r.subVaoM.toFixed(0)} m (alvo ${alvoM} m).`);
    },
    [projeto, selecionadoTrechoId, atualizar],
  );

  const onMedirPonto = useCallback((wgs84: LatLng) => setMedicao((m) => [...m, wgs84]), []);

  // E-01/A: aceita a sugestão de CE4 (vira estrutura manual no poste).
  const aplicarCE4 = useCallback(
    (id: string) => {
      if (projeto) atualizar(editarPonto(projeto, id, { estruturaManual: "CE4" }));
    },
    [projeto, atualizar],
  );
  // Aplica para-raios: acrescenta o sufixo -PR à estrutura do poste.
  const aplicarPR = useCallback(
    (id: string) => {
      if (!projeto) return;
      const base = separarEstrutura(estruturas.get(id)?.codigo ?? "").base || "CE3";
      atualizar(editarPonto(projeto, id, { estruturaManual: comporEstrutura(base, "PR") }));
    },
    [projeto, estruturas, atualizar],
  );
  const aplicarTodasCE4 = useCallback(() => {
    if (!projeto) return;
    let p = projeto;
    for (const s of sugestoesCE4) p = editarPonto(p, s.pontoId, { estruturaManual: "CE4" });
    atualizar(p);
    setMensagem(`CE4 aplicada em ${sugestoesCE4.length} poste(s) — amarração conforme a norma.`);
  }, [projeto, sugestoesCE4, atualizar]);

  // E-04: crava o poste medido a partir do referência, na direção/distância escolhidas.
  const onInserirPonto = useCallback(
    (spec: EspecInsercao) => {
      if (!projeto || !inserirRefId) return;
      const r =
        spec.tipo === "vao"
          ? inserirNoVao(projeto, inserirRefId, spec.vizinhoId, spec.distanciaM)
          : estenderPonto(projeto, inserirRefId, spec.azimuteGraus, spec.distanciaM, {
              tipoCabo: caboHerdado(projeto, inserirRefId),
            });
      if (ehErro(r)) {
        setErro(r.erro);
        return;
      }
      atualizar(r.projeto);
      setInserirRefId(null); // volta a pedir o próximo poste de referência (encadeia)
      setMensagem(`Ponto P${r.projeto.pontos.find((p) => p.id === r.id)?.numero ?? ""} inserido a ${spec.distanciaM} m.`);
    },
    [projeto, inserirRefId, atualizar],
  );

  // Inserção via guia elástico: clique no mapa calcula azimute + distância e chama estenderPonto.
  const onGuiaInserirClick = useCallback(
    (wgs84: LatLng) => {
      if (!projeto || !inserirRefId || !refInserir) return;
      const az = azimuteEntre(refInserir.wgs84, wgs84);
      const dist = distanciaM(refInserir.wgs84, wgs84);
      if (dist < 1) return; // clique muito perto do ref — ignora
      const r = estenderPonto(projeto, inserirRefId, az, dist, {
        tipoCabo: caboHerdado(projeto, inserirRefId),
      });
      if (ehErro(r)) { setErro(r.erro); return; }
      atualizar(r.projeto);
      setInserirRefId(null);
      const num = r.projeto.pontos.find((p) => p.id === r.id)?.numero ?? "";
      setMensagem(`P${num} inserido a ${dist.toFixed(0)} m.`);
    },
    [projeto, inserirRefId, refInserir, atualizar],
  );

  const aoSoltar = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setArrastando(false);
      const arquivo = e.dataTransfer.files?.[0];
      if (arquivo) void abrir(arquivo);
    },
    [abrir],
  );

  // Callbacks de edição do mapa.
  const onMoverPonto = useCallback(
    (id: string, wgs84: LatLng) => {
      if (projeto) atualizar(moverPonto(projeto, id, wgs84));
    },
    [projeto, atualizar],
  );

  const onAdicionarPonto = useCallback(
    (wgs84: LatLng) => {
      if (!projeto || typeof modo !== "object") return;
      const { projeto: novo, id } = adicionarPonto(projeto, modo.adicionar, wgs84);
      atualizar(novo);
      selecionarPonto(id);
      setModo("selecionar"); // adiciona um; para inserir outro, clica de novo na ferramenta
    },
    [projeto, modo, atualizar, selecionarPonto],
  );

  // Modo ligar: 1º clique escolhe a origem, 2º cria o trecho.
  // Modo inserir: o clique escolhe o poste de referência.
  const onPontoClicado = useCallback(
    (id: string) => {
      if (!projeto) return;
      if (modo === "inserir") {
        setInserirRefId(id);
        return;
      }
      if (modo !== "ligar") return;
      if (!ligarDeId) {
        setLigarDeId(id);
        return;
      }
      if (id !== ligarDeId) {
        const { projeto: novo } = adicionarTrecho(projeto, ligarDeId, id);
        atualizar(novo);
      }
      setLigarDeId(null); // pronto para ligar o próximo par (continua no modo)
    },
    [projeto, modo, ligarDeId, atualizar],
  );

  // Esc sai do modo atual / desmarca tudo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModo("selecionar");
        setLigarDeId(null);
        setMovendoId(null);
        setDestravadoId(null);
        setMedicao([]);
        setInserirRefId(null);
        setMostrarMateriais(false);
        setMostrarPrancha(false);
        setMostrarCamadas(false);
        setMostrarRede(false);
        setSelecionadoId(null);
        setSelecionadoTrechoId(null);
        setSelecionadaLinhaId(null);
        setMarcaCercaTipo(null);
        setRascunhoLinha([]);
        setModoSelecaoPrancha(false);
        setModoDesenharAreaBdgd(false);
        setBboxPendente(null);
        setModoInserirExistente(null);
        setSelecionadoExistente(null);
        setModoMoverExistente(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rel = estado.relatorio;
  const emAdd = typeof modo === "object";
  const emLigar = modo === "ligar";
  /** Levantamento do app ainda não virou projeto: somente leitura. */
  const levantamento = projeto ? ehLevantamento(projeto) : false;
  const projetoSemPacote = projeto ? semPacote(projeto) : false;

  return (
    <div className="app-shell">
      <header className="chrome-topbar">
        {/* Brand */}
        <div className="ct-brand">
          <span className="ct-logo">◆</span>
          <span className="ct-name">Markfield</span>
        </div>

        {/* Projeto / distribuidora — só aparece quando há projeto */}
        {projeto && (
          <div className="ct-project">
            <span className="ct-dist-badge">{bdgdFonteId.toUpperCase()}</span>
            <span className="ct-proj-name">{projeto.meta.nome || "Sem nome"}</span>
            {levantamento && <span className="ct-tipo-badge">LEVANTAMENTO</span>}
            {projeto.meta.pacote && <span className="ct-tipo-badge">{nomeTipoProjeto(projeto.meta.pacote.tipoProjeto)}</span>}
            <button
              className="ct-fechar-projeto"
              onClick={fecharProjeto}
              title="Fechar projeto"
            >
              ×
            </button>
          </div>
        )}

        {/* Arquivo */}
        <div className="ct-group">
          <button className="cr-btn" onClick={() => setProjetosAberto(true)}>
            Abrir
          </button>
          <button className="cr-btn" onClick={() => setNovoProjetoAberto(true)}>
            Novo
          </button>
          {projeto && !levantamento && (
            <button className={`cr-btn${salvo ? "" : " unsaved"}`} onClick={() => void salvar()}>
              {salvo ? "Salvar" : "● Salvar"}
            </button>
          )}
          {projeto && !levantamento && (
            <button className="cr-btn" onClick={() => mergeInputRef.current?.click()} disabled={carregando}>
              Mesclar
            </button>
          )}
          {projeto && (
            <button className="cr-btn" onClick={exportarDxf}>
              DXF
            </button>
          )}
          {!levantamento && (
            <button className="cr-btn" onClick={() => kmlInputRef.current?.click()}>
              KML
            </button>
          )}
        </div>


        <div className="ct-busca-area">
          <BarraFerramentas
            trafosData={trafosData}
            onVoarPara={(alvo) => setVoarPara({ ...alvo })}
          />
        </div>

        {/* Resumo do projeto */}
        {rel && projeto && (
          <div className="ct-resumo">
            {projeto.pontos.length} postes · {rel.trechos + rel.linhasLivres} trechos
            <span style={{ opacity: 0.45 }}> · build {BUILD}</span>
            {!salvo && <span className="ct-unsaved-dot"> ●</span>}
          </div>
        )}

        {/* inputs ocultos */}
        <div className="topbar-acoes" style={{ display: "none" }}>
          {/* Mapa base: rede existente (BDGD) — sempre visível */}
          <div className="tb-grupo" role="group" aria-label="Mapa">
            <button
              className={`btn btn-rede-ex${mostrarCamadas ? " btn-ativo" : ""}`}
              onClick={() => setMostrarCamadas((v) => !v)}
              title="Rede existente da distribuidora (BDGD ANEEL)"
            >
              🗺 Rede existente
            </button>
          </div>
          <span className="tb-sep" aria-hidden="true" />

          {/* Arquivo: abrir, salvar, exportar */}
          <div className="tb-grupo" role="group" aria-label="Arquivo">
            <button className="btn" onClick={() => inputRef.current?.click()} disabled={carregando}>
              {carregando ? "Abrindo…" : projeto ? "Abrir outro" : "Abrir projeto"}
            </button>
            {projeto && (
              <button
                className={`btn${salvo ? "" : " btn-ativo"}`}
                onClick={() => void salvar()}
                title="Baixa o projeto editado como .mkf (reabra depois para continuar)"
              >
                {salvo ? "Salvar .mkf" : "● Salvar .mkf"}
              </button>
            )}
            {projeto && (
              <button
                className="btn"
                onClick={() => mergeInputRef.current?.click()}
                disabled={carregando}
                title="Junta um segundo .mkf (outra equipe/dia) neste projeto, sem duplicar o que é comum"
              >
                Mesclar .mkf
              </button>
            )}
            {projeto && (
              <button
                className="btn"
                onClick={exportarDxf}
                title="Exporta o cadastro georreferenciado (UTM) em DXF, nas camadas da Elektro"
              >
                Exportar DXF
              </button>
            )}
          </div>

          {/* Editar: adicionar, ligar, dividir vãos */}
          {projeto && <span className="tb-sep" aria-hidden="true" />}
          {projeto && (
            <div className="tb-grupo" role="group" aria-label="Editar">
              <button
                className={`btn${emAdd ? " btn-ativo" : ""}`}
                onClick={() => {
                  setLigarDeId(null);
                  setMovendoId(null);
                  setModo(emAdd ? "selecionar" : { adicionar: "postePropostoo" });
                }}
              >
                + Adicionar ponto
              </button>
              <button
                className={`btn${emLigar ? " btn-ativo" : ""}`}
                onClick={() => {
                  setLigarDeId(null);
                  selecionarPonto(null);
                  selecionarTrecho(null);
                  setModo(emLigar ? "selecionar" : "ligar");
                }}
              >
                Ligar postes
              </button>
              <button
                className="btn"
                onClick={dividir}
                disabled={longos.length === 0}
                title={
                  longos.length
                    ? `Posta os vãos acima de ${VAO_MAXIMO_M} m (${longos.length}) em vãos ≤ ${VAO_MAXIMO_M} m. Depois, refine cada vão pelo painel do trecho.`
                    : `Todos os vãos já estão dentro de ${VAO_MAXIMO_M} m`
                }
              >
                Dividir vãos{longos.length ? ` (${longos.length})` : ""}
              </button>
              <button
                className={`btn${modo === "inserir" ? " btn-ativo" : ""}`}
                onClick={() => {
                  setLigarDeId(null);
                  setMovendoId(null);
                  setInserirRefId(null);
                  selecionarPonto(null);
                  selecionarTrecho(null);
                  setModo(modo === "inserir" ? "selecionar" : "inserir");
                }}
                title="Insere um poste no alinhamento da rede a uma distância medida a partir de um poste de referência"
              >
                Inserir medido
              </button>
            </div>
          )}

          {/* Ver: medir, fotos, rede */}
          {projeto && <span className="tb-sep" aria-hidden="true" />}
          {projeto && (
            <div className="tb-grupo" role="group" aria-label="Ver">
              <button
                className={`btn${emMedir ? " btn-ativo" : ""}`}
                onClick={() => {
                  setMedicao([]);
                  setLigarDeId(null);
                  setMovendoId(null);
                  selecionarPonto(null);
                  selecionarTrecho(null);
                  setModo(emMedir ? "selecionar" : "medir");
                }}
                title="Régua: clique no mapa para medir distâncias (metros)"
              >
                Medir
              </button>
              <button
                className={`btn${mostrarFotos ? "" : " btn-ativo"}`}
                onClick={() => setMostrarFotos((v) => !v)}
                title={mostrarFotos ? "Esconder as fotos do mapa" : "Mostrar as fotos do mapa"}
              >
                {mostrarFotos ? "Ocultar fotos" : "Mostrar fotos"}
              </button>
              <button
                className={`btn${mostrarNumeros ? " btn-ativo" : ""}`}
                onClick={() => setMostrarNumeros((v) => !v)}
                title="Mostra/esconde o número de cada poste no mapa"
              >
                Números
              </button>
              <button
                className={`btn${mostrarRede ? " btn-ativo" : ""}`}
                onClick={() => {
                  const abrir = !mostrarRede;
                  setMostrarRede(abrir);
                  if (abrir) { selecionarPonto(null); selecionarTrecho(null); }
                }}
                title="Propriedades da rede: tipo (compacta/nua) e fases (1Ø/2Ø/3Ø)"
              >
                Rede
              </button>
              <button
                className={`btn${mostrarMateriais ? " btn-ativo" : ""}`}
                onClick={() => {
                  const abrir = !mostrarMateriais;
                  setMostrarMateriais(abrir);
                  if (abrir) {
                    selecionarPonto(null);
                    selecionarTrecho(null);
                  }
                }}
                title="Quantitativo do projeto (estruturas, cabo, espaçadores, estais, para-raios)"
              >
                Materiais
              </button>
              <button
                className={`btn${mostrarPrancha || modoSelecaoPrancha ? " btn-ativo" : ""}`}
                onClick={() => {
                  if (modoSelecaoPrancha) { setModoSelecaoPrancha(false); return; }
                  if (mostrarPrancha) { setMostrarPrancha(false); return; }
                  selecionarPonto(null);
                  selecionarTrecho(null);
                  setMostrarMateriais(false);
                  // Rede existente vem do levantamento (app) — não captura mais a BDGD.
                  setCapturaBboxPrancha(null);
                  setMostrarPrancha(true);
                }}
                title="Gera a prancha do projeto"
              >
                Prancha
              </button>
              <button
                className={`btn btn-rede${modoRede ? " btn-ativo" : ""}`}
                onClick={() => setModoRede((v) => !v)}
                title="Classifica os postes (fonte, ângulo, derivação, fim) e traça a rota a partir da fonte"
              >
                Rede
              </button>
            </div>
          )}

          <input
            ref={inputRef}
            type="file"
            accept=".zip,.kml,.mkf"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void abrir(f);
              e.target.value = "";
            }}
          />
          <input
            ref={kmlInputRef}
            type="file"
            accept=".kml,.kmz"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onAbrirKmlRede(f);
              e.target.value = "";
            }}
          />
          <input
            ref={mergeInputRef}
            type="file"
            accept=".mkf"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void mesclar(f);
              e.target.value = "";
            }}
          />
        </div>

      </header>

      <div className="shell-body">

        {/* Toolbar vertical esquerda */}
        <nav className="chrome-toolbar-v">
          {projeto && (
            <>
              {!levantamento && (
              <>
              <span className="tv-group-label">Edição</span>
              <button
                className={`tv-btn${emAdd ? " active" : ""}`}
                onClick={() => {
                  setLigarDeId(null);
                  setMovendoId(null);
                  setModo(emAdd ? "selecionar" : { adicionar: "postePropostoo" });
                }}
                title="Adicionar poste"
              >
                <span className="tv-icon">＋</span>
                <span className="tv-label">Ponto</span>
              </button>
              <button
                className={`tv-btn${emLigar ? " active" : ""}`}
                onClick={() => {
                  setLigarDeId(null);
                  selecionarPonto(null);
                  selecionarTrecho(null);
                  setModo(emLigar ? "selecionar" : "ligar");
                }}
                title="Ligar postes"
              >
                <span className="tv-icon">⌁</span>
                <span className="tv-label">Ligar</span>
              </button>
              <button
                className={`tv-btn${modo === "inserir" ? " active" : ""}`}
                onClick={() => {
                  selecionarPonto(null);
                  selecionarTrecho(null);
                  setModo(modo === "inserir" ? "selecionar" : "inserir");
                }}
                title="Inserir ponto medido"
              >
                <span className="tv-icon">↓</span>
                <span className="tv-label">Inserir</span>
              </button>
              <button
                className="tv-btn"
                onClick={dividir}
                disabled={longos.length === 0}
                title="Dividir vãos longos"
              >
                <span className="tv-icon">⊕</span>
                <span className="tv-label">Dividir{longos.length ? ` ${longos.length}` : ""}</span>
              </button>
              <button
                className={`tv-btn${modo === "linha" ? " active" : ""}`}
                onClick={() => {
                  setLigarDeId(null);
                  selecionarPonto(null);
                  selecionarTrecho(null);
                  setSelecionadaLinhaId(null);
                  setModo(modo === "linha" ? "selecionar" : "linha");
                }}
                title="Desenhar linha (cerca, caminho, córrego…)"
              >
                <span className="tv-icon">〰</span>
                <span className="tv-label">Linha</span>
              </button>
              <div className="tv-sep" />
              </>
              )}
              <span className="tv-group-label">Medição</span>
              <button
                className={`tv-btn${emMedir ? " active" : ""}`}
                onClick={() => {
                  setMedicao([]);
                  setLigarDeId(null);
                  setMovendoId(null);
                  selecionarPonto(null);
                  selecionarTrecho(null);
                  setModo(emMedir ? "selecionar" : "medir");
                }}
                title="Régua de medição"
              >
                <span className="tv-icon">📏</span>
                <span className="tv-label">Medir</span>
              </button>
              <div className="tv-sep" />
              {!levantamento && (
              <>
              <span className="tv-group-label">Projeto</span>
              <button
                className={`tv-btn${modoRede ? " active-green" : ""}`}
                onClick={() => setModoRede((v) => !v)}
                title="Análise: verifica pendências do projeto (estruturas, estais, amarração, para-raios)"
              >
                <span className="tv-icon">⚡</span>
                <span className="tv-label">Análise</span>
              </button>
              <button
                className={`tv-btn${mostrarMateriais ? " active" : ""}`}
                onClick={() => {
                  const abrir = !mostrarMateriais;
                  setMostrarMateriais(abrir);
                  if (abrir) {
                    selecionarPonto(null);
                    selecionarTrecho(null);
                  }
                }}
                title="Quantitativo de materiais"
              >
                <span className="tv-icon">≡</span>
                <span className="tv-label">Mats</span>
              </button>
              <button
                className={`tv-btn${mostrarPrancha || modoSelecaoPrancha ? " active" : ""}`}
                onClick={() => {
                  if (modoSelecaoPrancha) { setModoSelecaoPrancha(false); return; }
                  if (mostrarPrancha) { setMostrarPrancha(false); return; }
                  selecionarPonto(null);
                  selecionarTrecho(null);
                  setMostrarMateriais(false);
                  setCapturaBboxPrancha(null);
                  setMostrarPrancha(true);
                }}
                title="Gerar prancha"
              >
                <span className="tv-icon">📄</span>
                <span className="tv-label">Prancha</span>
              </button>
              </>
              )}
{/* Botão "Área" (captura BDGD) desativado: a rede existente vem do levantamento do app. */}
            </>
          )}
        </nav>

        <main
        className={`workspace${arrastando ? " arrastando" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={aoSoltar}
      >
        {mostrarOverture && statsOverture && (
          <div className="overture-stats" role="status">
            <strong>Overture — nesta tela</strong>
            {statsOverture.erro ? (
              <span>{statsOverture.erro}</span>
            ) : (
              <>
                <span>🏠 {statsOverture.construcoes} construções</span>
                <span>💧 {statsOverture.agua} água (rio/lago)</span>
                <span>🌳 {statsOverture.vegetacao} mata/arbustos</span>
                <span>🌾 {statsOverture.brejo} brejo</span>
              </>
            )}
            <small>Dá zoom ~16 para ver o detalhe. Fonte: Overture Maps</small>
          </div>
        )}
        {projeto && levantamento && (
          <div className="faixa-levantamento">
            <span>Levantamento de campo — somente leitura</span>
            <button onClick={() => setCriarDeLevAberto(true)}>Criar projeto</button>
          </div>
        )}
        {projeto && projetoSemPacote && (
          <div className="faixa-levantamento">
            <span>Projeto sem concessionária e tipo definidos</span>
            <button onClick={() => setClassificarAberto(true)}>Definir</button>
          </div>
        )}
        <MapCanvas
          projeto={projeto}
          imagens={estado.imagens}
          selecionadoId={modo === "inserir" ? inserirRefId : selecionadoId}
          selecionadoTrechoId={selecionadoTrechoId}
          modo={modo}
          rascunhoLinha={rascunhoLinha}
          corRascunhoLinha={infoEstiloLinha(estiloLinhaNova).cor}
          selecionadaLinhaId={selecionadaLinhaId}
          onSelecionarLinha={(id) => {
            setSelecionadaLinhaId(id);
            setMarcaCercaTipo(null);
          }}
          marcasCerca={(projeto?.linhasLivres ?? []).flatMap((l) =>
            (l.marcas ?? []).map((m) => ({ id: m.id, tipo: m.tipo, lat: m.pos.lat, lng: m.pos.lng })),
          )}
          modoMarcaCerca={selecionadaLinha && projeto && !levantamento ? marcaCercaTipo : null}
          onMarcaCerca={(c) => {
            if (projeto && selecionadaLinha && marcaCercaTipo) {
              atualizar(adicionarMarcaCerca(projeto, selecionadaLinha.id, marcaCercaTipo, c));
            }
          }}
          onEditarCaminhoLinha={(id, caminho) => { if (projeto) atualizar(editarCaminhoLinha(projeto, id, caminho)); }}
          onLinhaPonto={aoPontoLinha}
          onLinhaConcluir={concluirLinha}
          ligarDeId={ligarDeId}
          chaveEnquadramento={chaveEnq}
          onSelecionar={selecionarPonto}
          onSelecionarTrecho={selecionarTrecho}
          onMoverPonto={onMoverPonto}
          onAdicionarPonto={onAdicionarPonto}
          onPontoClicado={onPontoClicado}
          papeis={papeis}
          modoRede={modoRede}
          movendoId={movendoId}
          rotulosEstrutura={rotulosEstrutura}
          estaiIds={estaiIds}
          estaiInstaladoIds={estaiInstaladoIds}
          sugCE4Ids={sugCE4Ids}
          estribosIds={estribosIds}
          confirmadosIds={confirmadosIds}
          estais={estais}
          medicao={medicao}
          onMedirPonto={onMedirPonto}
          onEscolherReferencia={(c) => {
            if (!projeto) return;
            const d = projeto.meta.dadosPrancha ?? {};
            const nome = d.situacao?.referencia?.nome;
            atualizar(editarDadosPrancha(projeto, { ...d, situacao: { ...d.situacao, referencia: { lat: c.lat, lng: c.lng, nome } } }));
            setModo("selecionar");
            setMostrarPrancha(true);
          }}
          mostrarFotos={mostrarFotos && !modoRede}
          mostrarNumeros={mostrarNumeros}
          camadasBdgdVisiveis={camadasBdgdVisiveis}
          bdgdFonteId={bdgdFonteId}
          bdgdCarregarTrigger={bdgdCarregarTrigger}
          onBdgdCarregado={onBdgdCarregado}
          capturarContextoBdgdTrigger={capturarContextoBdgdTrigger}
          wgs84Derivacao={wgs84Derivacao}
          onAreaBdgdCapturada={onAreaBdgdCapturada}
          estiloBase={estiloBase}
          mostrarOverture={mostrarOverture}
          onOvertureStats={setStatsOverture}
          voarPara={voarPara}
          kmlRedeGeojson={kmlRedeGeojson}
          kmlRedeVisivel={kmlRedeVisivel}
          modoSelecaoPrancha={modoSelecaoPrancha}
          capturaBbox={capturaBboxPrancha}
          onBboxPranchaConfirmado={onBboxPranchaConfirmado}
          onBdgdElementoClicado={modo === "inserir" ? undefined : onBdgdElementoClicado}
          modoBdgdCorrigir={modoBdgdCorrigir}
          onCorrigirPosicaoEscolhida={onCorrigirPosicaoEscolhida}
          bdgdDeltaAplicado={bdgdDeltaAplicado}
          bdgdCorrecoesPostes={bdgdCorrecoesPostes.length > 0 ? bdgdCorrecoesPostes : null}
          areaBdgd={projeto?.areaBdgd ?? null}
          modoDesenharAreaBdgd={modoDesenharAreaBdgd}
          onAreaBdgdBboxDefinido={onAreaBdgdBboxDefinido}
          modoInserirExistente={modoInserirExistente}
          onInserirPosteExistente={onInserirPosteExistente}
          onInserirTrafoExistente={onInserirTrafoExistente}
          onInserirSegmentoExistente={onInserirSegmentoExistente}
          onSelecionarPosteExistente={modo === "inserir" ? undefined : onSelecionarPosteExistente}
          onSelecionarTrafoExistente={modo === "inserir" ? undefined : onSelecionarTrafoExistente}
          elementoExistenteSelecionado={selecionadoExistente}
          modoMoverElementoExistente={modoMoverExistente}
          onMoverElementoExistente={onMoverElementoExistente}
          inserirGuiaRef={inserirGuiaRef}
          onGuiaInserirClick={onGuiaInserirClick}
        />

        {/* BarraFerramentas movida para a topbar */}

        {splash && <SplashScreen onDone={() => setSplash(false)} />}

        {emAdd && (
          <div className="modo-bar">
            <span>Clique no mapa para adicionar:</span>
            <select
              value={modo.adicionar}
              onChange={(e) => setModo({ adicionar: e.target.value as TipoPonto })}
            >
              {TIPOS_ADD.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.rotulo}
                </option>
              ))}
            </select>
            <button className="btn btn-mini" onClick={() => setModo("selecionar")}>
              Sair (Esc)
            </button>
          </div>
        )}

        {modo === "linha" && (
          <div className="modo-bar">
            <span>
              {rascunhoLinha.length === 0
                ? "Linha: clique no mapa para começar"
                : `Linha: ${rascunhoLinha.length} vértice${rascunhoLinha.length > 1 ? "s" : ""} · Enter ou duplo clique conclui · Backspace desfaz`}
            </span>
            <select value={estiloLinhaNova} onChange={(e) => setEstiloLinhaNova(e.target.value as EstiloLinha)}>
              {ESTILOS_LINHA.map((e) => (
                <option key={e.id} value={e.id}>{e.nome}</option>
              ))}
            </select>
            <button className="btn btn-mini" onClick={concluirLinha} disabled={rascunhoLinha.length < 2}>
              Concluir
            </button>
            <button className="btn btn-mini" onClick={() => { setRascunhoLinha([]); setModo("selecionar"); }}>
              Sair (Esc)
            </button>
          </div>
        )}

        {emLigar && (
          <div className="modo-bar">
            <span>
              {ligarDeId
                ? "Agora clique no poste de destino"
                : "Ligar rede: clique no poste de origem"}
            </span>
            <button
              className="btn btn-mini"
              onClick={() => {
                setLigarDeId(null);
                setModo("selecionar");
              }}
            >
              Sair (Esc)
            </button>
          </div>
        )}

        {modo === "referencia" && (
          <div className="modo-bar">
            <span>Ponto de referência: clique no mapa no marco (igreja, cruzamento, posto…)</span>
            <button className="btn btn-mini" onClick={() => { setModo("selecionar"); setMostrarPrancha(true); }}>
              Cancelar (voltar à prancha)
            </button>
          </div>
        )}

        {emMedir && (
          <div className="modo-bar">
            <span>
              {medicao.length < 2
                ? "Régua: clique nos pontos para medir"
                : `Distância: ${medicaoTotalM.toFixed(1)} m · ${medicao.length} pontos`}
            </span>
            <button className="btn btn-mini" onClick={() => setMedicao([])} disabled={!medicao.length}>
              Limpar
            </button>
            <button className="btn btn-mini" onClick={() => setModo("selecionar")}>
              Sair (Esc)
            </button>
          </div>
        )}

        {modo === "inserir" && !inserirRefId && (
          <div className="modo-bar">
            <span>Inserir ponto medido: clique no poste de referência</span>
            <button className="btn btn-mini" onClick={() => setModo("selecionar")}>
              Sair (Esc)
            </button>
          </div>
        )}

        {modo === "inserir" && refInserir && direcoesInserir && (
          <PainelInserir
            refPonto={refInserir}
            direcoes={direcoesInserir}
            onInserir={onInserirPonto}
            onTrocarReferencia={() => setInserirRefId(null)}
            onCancelar={() => setModo("selecionar")}
          />
        )}

        {movendoId && !emAdd && !emLigar && (
          <div className="modo-bar modo-bar-mover">
            <span>Arraste o ponto no mapa para o novo lugar</span>
            <button className="btn btn-mini" onClick={() => setMovendoId(null)}>
              Concluir (Esc)
            </button>
          </div>
        )}

        {modoSelecaoPrancha && (
          <div className="modo-bar modo-bar-prancha-area">
            <span>📐 Arraste um retângulo na área da rede existente para incluir na prancha</span>
            <button className="btn btn-mini" onClick={() => setModoSelecaoPrancha(false)}>
              Cancelar (Esc)
            </button>
          </div>
        )}

        {modoDesenharAreaBdgd && (
          <div className="modo-bar modo-bar-prancha-area">
            <span>🗺️ Arraste um retângulo no mapa para definir a área do projeto</span>
            <button className="btn btn-mini" onClick={() => setModoDesenharAreaBdgd(false)}>
              Cancelar (Esc)
            </button>
          </div>
        )}

        {bboxPendente && (() => {
          const { norte, sul, leste, oeste } = bboxPendente;
          const avgLat = (norte + sul) / 2;
          const alturaKm = Math.round(Math.abs(norte - sul) * 111);
          const larguraKm = Math.round(Math.abs(leste - oeste) * 111 * Math.cos(avgLat * Math.PI / 180));
          return (
            <div className="modo-bar modo-bar-bbox-confirmar">
              <span>
                📐 Área selecionada: <strong>{larguraKm} × {alturaKm} km</strong> — confirma?
              </span>
              <div className="modo-bar-acoes">
                <button className="btn btn-mini btn-confirmar" onClick={onConfirmarAreaBdgd}>
                  ✓ Confirmar
                </button>
                <button className="btn btn-mini" onClick={onRedesenharAreaBdgd}>
                  ↩ Redesenhar
                </button>
                <button className="btn btn-mini" onClick={() => setBboxPendente(null)}>
                  Cancelar (Esc)
                </button>
              </div>
            </div>
          );
        })()}

        {modoInserirExistente && (
          <div className="modo-bar modo-bar-inserir-existente">
            {modoInserirExistente === "poste" && (
              <span>🔵 Clique no mapa para inserir um <strong>poste existente</strong></span>
            )}
            {modoInserirExistente === "trafo" && (
              <span>🔴 Clique no mapa para inserir um <strong>transformador existente</strong></span>
            )}
            {modoInserirExistente === "segmento" && (
              <span>🔶 Clique em dois pontos para inserir um <strong>segmento de MT existente</strong></span>
            )}
            <button className="btn btn-mini" onClick={() => setModoInserirExistente(null)}>
              Sair (Esc)
            </button>
          </div>
        )}

        {/* ── Fluxo de correção de coordenada BDGD ── */}
        {bdgdSelecionado && !modoBdgdCorrigir && !bdgdDeltaPendente && (
          <div className="modo-bar modo-bar-bdgd">
            <span>
              🔵 {bdgdSelecionado.tipo === "trafo" ? "Transformador" : "Poste"} BDGD selecionado
            </span>
            <button className="btn btn-mini btn-accent" onClick={onIniciarCorrecaoBdgd}>
              Corrigir coordenada
            </button>
            <button className="btn btn-mini" onClick={onCancelarBdgd}>✕</button>
          </div>
        )}

        {modoBdgdCorrigir && (
          <div className="modo-bar modo-bar-bdgd">
            <span>🎯 Clique no poste de campo (ou em qualquer ponto do mapa) para a posição correta</span>
            <button className="btn btn-mini" onClick={onCancelarBdgd}>Cancelar</button>
          </div>
        )}

        {bdgdDeltaPendente && projeto?.areaBdgd && bdgdSelecionado && (
          <div className="modo-bar modo-bar-bdgd modo-bar-bdgd-confirmar">
            <span>
              Mover{" "}
              <strong>{bdgdSelecionado.tipo === "trafo" ? "transformador" : "poste"}</strong>{" "}
              <strong>{bdgdDeltaPendente.distM.toFixed(1)} m</strong>?
            </span>
            <button className="btn btn-mini btn-accent" onClick={onConfirmarSoEste}>
              Sim, corrigir
            </button>
            <button className="btn btn-mini" onClick={onCancelarBdgd}>Cancelar</button>
          </div>
        )}
        {/* ─────────────────────────────────────────── */}

        {selecionado && projeto && !levantamento && (
          <PainelPonto
            key={`${selecionado.id}:${selecionado.wgs84.lat},${selecionado.wgs84.lng}`}
            ponto={selecionado}
            qtdAutoEquip={
              projeto.trechos.some(
                (t) =>
                  (t.dePontoId === selecionado.id || t.aPontoId === selecionado.id) &&
                  t.classe === "primaria",
              )
                ? 3
                : 1
            }
            verificacaoPadrao={
              selecionado.tipo === "padraoEntrada"
                ? verificarPadrao(projeto, selecionado, PACK_ELEKTRO.normas.distMaxTrafoPadraoM)
                : undefined
            }
            tabelasDemanda={PACK_ELEKTRO.demanda}
            papel={posteModelado?.papel}
            deflexaoGraus={posteModelado?.deflexaoGraus}
            estrutura={estruturaSel}
            esforco={esforcoSel}
            travado={selecionado.origem !== "web"}
            destravado={destravadoId === selecionado.id}
            movendo={movendoId === selecionado.id}
            onEditar={(patch: PatchPonto) => atualizar(editarPonto(projeto, selecionado.id, patch))}
            onMover={(wgs84) => atualizar(moverPonto(projeto, selecionado.id, wgs84))}
            onMoverNoMapa={() =>
              setMovendoId((cur) => (cur === selecionado.id ? null : selecionado.id))
            }
            onDestravar={() => setDestravadoId(selecionado.id)}
            onDefinirFonte={() => atualizar(definirFonte(projeto, selecionado.id))}
            onExcluir={() => {
              atualizar(removerPonto(projeto, selecionado.id));
              selecionarPonto(null);
            }}
            onFechar={() => selecionarPonto(null)}
          />
        )}

        {selecionadoTrecho && projeto && !levantamento && (
          <PainelTrecho
            key={selecionadoTrecho.id}
            trecho={selecionadoTrecho}
            comprimentoM={compTrecho}
            vaoInfo={vaoInfo}
            tipoRede={projeto.meta.tipoRede ?? "compacta"}
            onEditarTipoRede={
              // Rede existente tem o tipo próprio (no trecho); trocar aqui só vale para a rede NOVA.
              selecionadoTrecho.situacao === "existente"
                ? undefined
                : (tipoRede) => atualizar({ ...projeto, meta: { ...projeto.meta, tipoRede } })
            }
            onAjustarVao={ajustarVaoSel}
            onRedividirVao={redividirVaoSel}
            onMudarSituacao={(situacao) =>
              atualizar(mudarSituacaoTrecho(projeto, selecionadoTrecho.id, situacao))
            }
            onEditar={(patch: PatchTrecho) =>
              atualizar(editarTrecho(projeto, selecionadoTrecho.id, patch))
            }
            onExcluir={() => {
              atualizar(removerTrecho(projeto, selecionadoTrecho.id));
              setSelecionadoTrechoId(null);
            }}
            onFechar={() => setSelecionadoTrechoId(null)}
          />
        )}

        {selecionadaLinha && projeto && !levantamento && (
          <PainelLinha
            key={selecionadaLinha.id}
            linha={selecionadaLinha}
            marcando={marcaCercaTipo}
            onMarcar={setMarcaCercaTipo}
            onRemoverMarca={(id) => atualizar(removerMarcaCerca(projeto, selecionadaLinha.id, id))}
            onEditar={(patch) => atualizar(editarLinhaLivre(projeto, selecionadaLinha.id, patch))}
            onExcluir={() => {
              atualizar(removerLinhaLivre(projeto, selecionadaLinha.id));
              setSelecionadaLinhaId(null);
            }}
            onFechar={() => { setSelecionadaLinhaId(null); setMarcaCercaTipo(null); }}
          />
        )}

        {selecionadoExistente && projeto?.areaBdgd && (
          <PainelElementoExistente
            tipo={selecionadoExistente.tipo}
            poste={selecionadoExistente.tipo === "poste"
              ? projeto.areaBdgd.postesBdgd[selecionadoExistente.idx]
              : undefined}
            trafo={selecionadoExistente.tipo === "trafo"
              ? projeto.areaBdgd.trafos[selecionadoExistente.idx]
              : undefined}
            modoMover={modoMoverExistente}
            onMover={() => setModoMoverExistente((v) => !v)}
            onExcluir={onExcluirExistente}
            onAdicionarPonto={onAdicionarPontoAquiExistente}
            onFechar={() => { setSelecionadoExistente(null); setModoMoverExistente(false); }}
          />
        )}

        {mostrarRede && projeto && !selecionado && !selecionadoTrecho && (
          <PainelRede
            meta={projeto.meta}
            onEditar={(patch) => atualizar({ ...projeto, meta: { ...projeto.meta, ...patch } })}
            onFechar={() => setMostrarRede(false)}
          />
        )}

        {mostrarMateriais && materiais && !selecionado && !selecionadoTrecho && (
          <PainelMateriais resumo={materiais} onFechar={() => setMostrarMateriais(false)} />
        )}

        {projeto && !modoRede && (
          <div className="legenda">
            <span><i className="pin" style={{ background: "#f59e0b" }} /> Poste proposto</span>
            <span><i className="pin" style={{ background: "#9e9e9e" }} /> Genérico</span>
            <span><i className="pin" style={{ background: "#38bdf8" }} /> Transformador</span>
            <span><i className="pin" style={{ background: "#4caf50" }} /> Foto</span>
          </div>
        )}

        {projeto && modoRede && rede && (
          <div className="legenda legenda-rede">
            <span><i className="pin" style={{ background: "#16a34a" }} /> Fonte {rede.resumo.fonte}</span>
            <span><i className="pin" style={{ background: "#9e9e9e" }} /> Tangente {rede.resumo.tangente}</span>
            <span><i className="pin" style={{ background: "#d97706" }} /> Ângulo {rede.resumo.angulo}</span>
            <span><i className="pin" style={{ background: "#a855f7" }} /> Derivação {rede.resumo.derivacao}</span>
            <span><i className="pin" style={{ background: "#38bdf8" }} /> Transformador {rede.resumo.trafo}</span>
            <span><i className="pin" style={{ background: "#ef4444" }} /> Fim {rede.resumo.fim}</span>
            {rede.resumo.isolado > 0 && (
              <span><i className="pin" style={{ background: "#6b7280" }} /> Solto {rede.resumo.isolado}</span>
            )}
          </div>
        )}

        {projeto && modoRede && rede && (
          <div className="rede-hud">
            <div className="rede-hud-topo">
              <strong>Modelo de rede</strong>
              <span>{rede.resumo.total} postes</span>
            </div>
            {!rede.temFonte && (
              <div className="rede-hud-aviso">
                Nenhuma fonte marcada. Selecione o poste de saída da rede e clique “Marcar como fonte”
                para traçar a rota.
              </div>
            )}
            {longos.length > 0 && (
              <div className="rede-hud-aviso">
                {longos.length} vão(s) acima de {VAO_MAXIMO_M} m — use “Dividir vãos”.
              </div>
            )}
            {resumoEstrutura.length > 0 && (
              <div className="rede-hud-estruturas">
                {resumoEstrutura.map(([cod, n]) => (
                  <span key={cod} className="estr-chip">
                    {cod} <strong>{n}</strong>
                  </span>
                ))}
              </div>
            )}
            {esforcos && (
              <div className="rede-hud-esforco">
                <label className="hud-vento">
                  <span>Vento</span>
                  <select
                    value={condicaoVento}
                    onChange={(e) => setCondicaoVento(e.target.value as CondicaoVento)}
                  >
                    {(["urbana", "rural_alto", "rural_medio_baixo"] as CondicaoVento[]).map((c) => (
                      <option key={c} value={c}>
                        {ROTULO_CONDICAO[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="hud-estai">
                  <i className="pin" style={{ background: "transparent", boxShadow: "inset 0 0 0 2px #e11d48" }} />{" "}
                  Estai pendente: <strong>{esforcos.pendentes}</strong>
                  {esforcos.instalados > 0 && ` · instalado ${esforcos.instalados}`} · tração{" "}
                  {esforcos.tracaoDaN} daN
                </span>
              </div>
            )}
            {lancesLongos.map((l, i) => (
              <div key={`amarra-${i}`} className="rede-hud-aviso">
                Lance de {l.comprimentoM.toFixed(0)} m sem amarração — norma pede CE4 a cada{" "}
                {LANCE_MAX_AMARRACAO_M} m.
              </div>
            ))}
            {sugestoesCE4.length > 0 && (
              <div className="rede-hud-ce4">
                <div className="rede-hud-ce4-topo">
                  <span>Sugestão de CE4 (amarração)</span>
                  <button className="btn-mini" onClick={aplicarTodasCE4}>
                    Aplicar todas ({sugestoesCE4.length})
                  </button>
                </div>
                {sugestoesCE4.map((s) => (
                  <div key={s.pontoId} className="ce4-sug">
                    <span>
                      <i className="pin" style={{ background: "transparent", boxShadow: "inset 0 0 0 2px #d97706" }} />{" "}
                      P{s.numero ?? "?"} · {s.posicaoM.toFixed(0)} m de {s.lanceComprimentoM.toFixed(0)} m
                    </span>
                    <span className="ce4-acoes">
                      <button className="btn-mini" onClick={() => aplicarCE4(s.pontoId)}>
                        Aplicar CE4
                      </button>
                      <button className="btn-mini-sec" onClick={() => selecionarPonto(s.pontoId)}>
                        Ver
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {(pararaios.length > 0 || estribos.length > 0 || confirmadosIds.size > 0) && (
              <div className="rede-hud-ce4">
                <div className="rede-hud-ce4-topo">
                  <span>Validações da norma</span>
                </div>
                {pararaios.map((pr) => (
                  <div key={pr.pontoId} className="ce4-sug">
                    <span>⚡ P{pr.numero ?? "?"} — para-raios ({pr.motivo})</span>
                    <span className="ce4-acoes">
                      <button className="btn-mini" onClick={() => aplicarPR(pr.pontoId)}>
                        Aplicar -PR
                      </button>
                      <button className="btn-mini-sec" onClick={() => selecionarPonto(pr.pontoId)}>
                        Ver
                      </button>
                    </span>
                  </div>
                ))}
                {estribosPendentes.map((s) => (
                  <div key={s.pontoId} className="ce4-sug">
                    <span>
                      <i className="pin" style={{ background: "transparent", boxShadow: "inset 0 0 0 2px #0891b2" }} />{" "}
                      P{s.numero ?? "?"} — estribo de espera ({s.posicaoM.toFixed(0)} m de {s.lanceComprimentoM.toFixed(0)} m)
                    </span>
                    <span className="ce4-acoes">
                      <button className="btn-mini-sec" onClick={() => selecionarPonto(s.pontoId)}>
                        Ver
                      </button>
                      <button
                        className="btn-mini"
                        title="Confirmar estribo neste poste"
                        onClick={() => projeto && atualizar(editarPonto(projeto, s.pontoId, { estriboEspera: true }))}
                      >
                        Marcar
                      </button>
                    </span>
                  </div>
                ))}
                {confirmadosIds.size > 0 && (
                  <div className="ce4-sug estribo-conf-linha">
                    <span style={{ color: "var(--fg-sec, #666)", fontStyle: "italic" }}>
                      ✓ {confirmadosIds.size} estribo{confirmadosIds.size > 1 ? "s" : ""} confirmado{confirmadosIds.size > 1 ? "s" : ""}
                    </span>
                  </div>
                )}
              </div>
            )}
            {rede.avisos.map((a, i) => (
              <div key={i} className="rede-hud-aviso">{a}</div>
            ))}
          </div>
        )}

        {erro && (
          <div className="erro" role="alert">
            {erro}
            <button className="erro-x" onClick={() => setErro(null)} aria-label="Fechar">×</button>
          </div>
        )}

        {mensagem && !erro && (
          <div className="aviso-ok" role="status">
            {mensagem}
            <button className="erro-x" onClick={() => setMensagem(null)} aria-label="Fechar">×</button>
          </div>
        )}
      </main>

        {/* Painel de camadas — coluna lateral direita (entre workspace e toolbar) */}
        {mostrarCamadas && (
          <PainelCamadas
            fonteId={bdgdFonteId}
            ativas={camadasBdgdVisiveis}
            carregando={carregandoBdgd}
            erro={bdgdErro}
            onToggle={onToggleCamada}
            onCarregar={onCarregarBdgd}
            onChangeFonte={setBdgdFonteId}
            onFechar={() => setMostrarCamadas(false)}
          />
        )}

        {/* Toolbar vertical direita — Camadas (sempre visível) */}
        <nav className="chrome-toolbar-r">
          <span className="tv-group-label">Camadas</span>
          <button
            className={`tv-btn${mostrarCamadas ? " active" : ""}`}
            onClick={() => setMostrarCamadas((v) => !v)}
            title="Camadas de dados (BDGD, KML, CAR, APP…)"
          >
            <span className="tv-icon">🗺</span>
            <span className="tv-label">BDGD</span>
          </button>
          <button
            className={`tv-btn${mostrarOverture ? " active" : ""}`}
            onClick={() => setMostrarOverture((v) => !v)}
            title="Overture Maps (teste): edificações, água e cobertura do solo — vetor aberto"
          >
            <span className="tv-icon">🏠</span>
            <span className="tv-label">Overt.</span>
          </button>

          {projeto && (
            <>
              <button
                className={`tv-btn${mostrarFotos ? " active" : ""}`}
                onClick={() => setMostrarFotos((v) => !v)}
                title={mostrarFotos ? "Fotos visíveis — clique para ocultar" : "Fotos ocultas — clique para mostrar"}
              >
                <span className="tv-icon">📷</span>
                <span className="tv-label">Fotos</span>
              </button>
              <button
                className={`tv-btn${mostrarNumeros ? " active" : ""}`}
                onClick={() => setMostrarNumeros((v) => !v)}
                title={mostrarNumeros ? "Números visíveis — clique para ocultar" : "Números ocultos — clique para mostrar"}
              >
                <span className="tv-icon">#</span>
                <span className="tv-label">Nums</span>
              </button>
            </>
          )}

          <div className="tv-sep" />
          <span className="tv-group-label">Mapa</span>
          <button
            className={`tv-btn${estiloBase === "satellite" ? " active" : ""}`}
            onClick={() => setEstiloBase("satellite")}
            title="Satélite"
          >
            <span className="tv-icon">🛰</span>
            <span className="tv-label">Sat</span>
          </button>
          <button
            className={`tv-btn${estiloBase === "hybrid" ? " active" : ""}`}
            onClick={() => setEstiloBase("hybrid")}
            title="Híbrido"
          >
            <span className="tv-icon">🌍</span>
            <span className="tv-label">Híb</span>
          </button>
          <button
            className={`tv-btn${estiloBase === "streets" ? " active" : ""}`}
            onClick={() => setEstiloBase("streets")}
            title="Ruas"
          >
            <span className="tv-icon">🗺</span>
            <span className="tv-label">Ruas</span>
          </button>
        </nav>

      </div>{/* shell-body */}

      {/* Status bar */}
      <footer className="chrome-status">
        {projeto && <span className="cs-dist">{bdgdFonteId.toUpperCase()}</span>}
        {projeto && (
          <>
            <span className="cs-sep" />
            <span className="cs-item"><strong>{projeto.pontos.length}</strong> postes</span>
            <span className="cs-item">· <strong>{projeto.trechos.length}</strong> trechos</span>
          </>
        )}
        {!salvo && projeto && <span className="cs-unsaved">● não salvo</span>}
      </footer>

      {mostrarPrancha && projeto && (
        <PranchaView
          projeto={projeto}
          esforcos={esforcos}
          rotulosEstrutura={rotulosEstrutura}
          materiais={materiais}
          onFechar={() => setMostrarPrancha(false)}
          onEditarPonto={(id, patch) => atualizar(editarPonto(projeto, id, patch))}
          onEditarTrecho={(id, patch) => atualizar(editarTrecho(projeto, id, patch))}
          onEditarMarcaCerca={(lid, mid, patch) => atualizar(editarMarcaCerca(projeto, lid, mid, patch))}
          onEditarDados={(d) => atualizar(editarDadosPrancha(projeto, d))}
          onEscolherReferencia={() => { setMostrarPrancha(false); setModo("referencia"); }}
          areaBdgd={projeto?.areaBdgd}
        />
      )}

      {projetosAberto && (
        <ProjetosModal
          onAbrir={(entry) => void abrirDeDb(entry)}
          onAbrirArquivo={() => inputRef.current?.click()}
          onFechar={() => setProjetosAberto(false)}
        />
      )}

      {novoProjetoAberto && (
        <NovoProjetoModal
          modo="novo"
          onConfirmar={(nome, pacote) => void criarESalvar(nome, "elektro", pacote)}
          onCancelar={() => setNovoProjetoAberto(false)}
        />
      )}

      {criarDeLevAberto && projeto && levantamento && (
        <NovoProjetoModal
          modo="levantamento"
          nomeInicial={projeto.meta.nome}
          onConfirmar={criarProjetoDoLevantamento}
          onCancelar={() => setCriarDeLevAberto(false)}
        />
      )}

      {classificarAberto && projeto && projetoSemPacote && (
        <NovoProjetoModal
          modo="classificar"
          onConfirmar={classificarProjeto}
          onCancelar={() => setClassificarAberto(false)}
        />
      )}
    </div>
  );
}

