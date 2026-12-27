import type { CargasPadrao, ItemCarga, TipoCarga } from "./model";

/**
 * Cálculo de carga instalada, demanda e categoria do padrão de entrada.
 *
 * O MOTOR (este arquivo) só sabe fazer as contas; TODOS os valores normativos (fatores de demanda,
 * potências padronizadas, categorias, limites) vêm do PACOTE da concessionária (`TabelasDemanda`).
 * Primeiro pacote: Neoenergia Elektro — DIS-NOR-030 Rev. 07 (17/04/2026), ver `packs/elektroDemanda.ts`.
 */

/** Tabela de fator por quantidade: `[qtdAte, fd]`, ordenada; o último limite é `Infinity`. */
export type FatorPorQtd = ReadonlyArray<readonly [number, number]>;

export interface Tabela22Item {
  rotulo: string;
  /** Carga mínima recomendada (W/m²) — só informativa. */
  wm2?: number;
  /**
   * Fator de demanda sobre a carga de iluminação + tomadas:
   * `faixas` = `[kVAAte, fd]` incrementais (o excedente usa o fator seguinte);
   * `split` = fator próprio para iluminação e para tomadas.
   */
  fd: { faixas: ReadonlyArray<readonly [number, number]> } | { split: { ilum: number; tom: number } };
}

export interface MotorTabela {
  cv: number;
  w: number;
  va: number;
}

export interface CondicionadorTabela {
  btu: number;
  va: number;
  w: number;
}

export interface CategoriaPadrao {
  id: string;
  tensao: "220/127" | "230/115" | "380/220";
  fases: 1 | 2 | 3;
  /** Faixa de carga instalada exibida (kW), como na norma. */
  cargaFaixa: string;
  cargaMaxKw: number;
  /** Faixa de demanda (kVA) — só trifásico. */
  demandaFaixa?: string;
  demandaMaxKva?: number;
  disjuntorA: number;
  conexaoAereo: string;
  entradaEmbutido: string;
  entradaSubterraneo?: string;
  distribuicao: string;
  caixa: string;
  medicao: "Direta" | "Indireta";
  eletroduto: string;
  aterramentoEletroduto: string;
  /** Limite do maior motor (cv): FN = monofásico fase-neutro; FF = fase-fase; TF = trifásico. */
  limMotorCv: { fn?: number; ff?: number; tf?: number };
  /** Exclusiva de clientes rurais em regiões específicas. */
  rural?: boolean;
}

export interface TabelasDemanda {
  /** Origem das tabelas, ex.: "DIS-NOR-030 Rev. 07". */
  fonte: string;
  tensaoPadrao: "220/127" | "230/115" | "380/220";
  /** Potências padronizadas (W) — item 6.26.2.1. */
  eletrodomesticosW: Record<"torneira" | "chuveiro" | "lavarRoupas" | "lavaLouca" | "secadora" | "microondas" | "fornoEletrico" | "ferro", number>;
  /** Tabela 5: `[areaAteM2 (exclusivo), tomadas100W, tomadasCozinha600W]`. */
  tomadasPorArea: ReadonlyArray<readonly [number, number, number]>;
  areaMaxTabelaM2: number;
  tomadaW: number;
  tomadaCozinhaW: number;
  iluminacaoPorComodoW: number;
  /** Tabela 6 (kW): `[cargaAteKw, fd]`. */
  fdTomadasIlumRes: FatorPorQtd;
  fdChuveiros: FatorPorQtd; // Tabela 7
  fdBoiler: FatorPorQtd; // Tabela 8
  fdGrupoD: FatorPorQtd; // Tabela 9
  fdFogoes: FatorPorQtd; // Tabela 10
  condicionadores: readonly CondicionadorTabela[]; // Tabela 11
  fdArComercial: FatorPorQtd; // Tabela 12
  fdArResidencial: FatorPorQtd;
  fdVE: FatorPorQtd; // Tabela 13
  fdBombas: FatorPorQtd; // Tabela 16
  fdMotores: { maior: number; demais: number }; // Tabela 14
  fdEspeciais: { maior: number; demais: number }; // Tabela 15
  motoresMono: readonly MotorTabela[]; // Tabela 18
  motoresTri: readonly MotorTabela[]; // Tabela 19
  tabela22: Record<string, Tabela22Item>;
  fp: {
    iluminacao: { incandescente: number; fluorescente: number; led: number };
    tomadas: number;
    /** Grupo (d): secadora, lavadoras, micro-ondas… (6.27.4). */
    grupoD: number;
    /** Motor sem dados de placa de fator de potência. */
    motorPadrao: number;
  };
  veDefaultW: number;
  limites: {
    cargaMaxKw: number;
    /** Ligações residenciais/comerciais acima disto são "significativas" → estudo da rede (6.17.2). */
    estudoRedeKw: number;
    /** Estação de recarga: total da UC acima disto → estudo da rede (6.26.4.2). */
    estudoVeKw: number;
    /** Entre estes valores de carga, equipamento perturbador leva à média tensão (6.2.2). */
    perturbadorFaixaKw: readonly [number, number];
    motorTrifPerturbadorCv: number;
    soldaTransfKva: Record<"220/127" | "230/115" | "380/220", number>;
    raiosXKva: number;
  };
  categorias: readonly CategoriaPadrao[];
}

// ─── Resultado ───────────────────────────────────────────────────────────────

export type GrupoDemanda = "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i" | "j" | "k";

export interface LinhaCalculo {
  grupo: GrupoDemanda;
  descricao: string;
  /** Carga instalada da linha (W). */
  cargaW: number;
  fd: number;
  fp: number;
  /** Demanda da linha (VA). */
  demandaVA: number;
}

export interface Aviso {
  nivel: "erro" | "aviso" | "info";
  texto: string;
}

export interface MotorMaior {
  cv: number;
  trifasico: boolean;
}

export interface ResultadoDemanda {
  cargaInstaladaKw: number;
  demandaKva: number;
  /** Demanda por grupo (kVA). */
  parcelasKva: Partial<Record<GrupoDemanda, number>>;
  linhas: LinhaCalculo[];
  /** Maior motor trifásico e maior monofásico (limitam a categoria). */
  maiorMotorTri?: MotorMaior;
  maiorMotorMono?: MotorMaior;
  avisos: Aviso[];
}

// ─── Utilitários ─────────────────────────────────────────────────────────────

export function fatorPorQtd(tab: FatorPorQtd, n: number): number {
  for (const [lim, fd] of tab) if (n <= lim) return fd;
  return tab[tab.length - 1][1];
}

const soma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const arred = (x: number, casas = 3) => Math.round(x * 10 ** casas) / 10 ** casas;

function qtdDe(it: ItemCarga): number {
  return Number.isFinite(it.qtd) && it.qtd > 0 ? Math.floor(it.qtd) : 0;
}

/** Tomadas e iluminação residenciais: devolve a carga (W) e a descrição. */
export function cargaTomadasIlumResidencial(c: CargasPadrao, t: TabelasDemanda): { tomadasW: number; ilumW: number; avisos: Aviso[] } {
  const avisos: Aviso[] = [];
  const area = c.areaM2 ?? 0;
  let q100 = 0;
  let qCoz = 3;
  if (area > 0 && area <= t.areaMaxTabelaM2) {
    const linha = t.tomadasPorArea.find(([ate]) => area < ate) ?? t.tomadasPorArea[t.tomadasPorArea.length - 1];
    q100 = linha[1];
    qCoz = linha[2];
  } else if (area > t.areaMaxTabelaM2) {
    if (!c.tomadasDeclaradas) avisos.push({ nivel: "aviso", texto: `Área acima de ${t.areaMaxTabelaM2} m²: declare o nº de tomadas (${t.tomadaW} W cada).` });
    qCoz = 3;
  } else {
    avisos.push({ nivel: "aviso", texto: "Informe a área construída para calcular as tomadas mínimas (Tabela 5)." });
  }
  // Declarado maior que o mínimo prevalece (Tabela 5, nota 1).
  if (c.tomadasDeclaradas && c.tomadasDeclaradas > q100) q100 = c.tomadasDeclaradas;
  const tomadasW = q100 * t.tomadaW + qCoz * t.tomadaCozinhaW;
  const ilumW = (c.comodos ?? 0) * t.iluminacaoPorComodoW;
  if (!c.comodos) avisos.push({ nivel: "aviso", texto: "Informe o nº de cômodos/corredores (1 ponto de luz de 100 W cada)." });
  return { tomadasW, ilumW, avisos };
}

export function motorDaTabela(t: TabelasDemanda, cv: number, trifasico: boolean): { motor: MotorTabela; arredondado: boolean } | undefined {
  const tab = trifasico ? t.motoresTri : t.motoresMono;
  const exato = tab.find((m) => Math.abs(m.cv - cv) < 1e-6);
  if (exato) return { motor: exato, arredondado: false };
  const acima = tab.find((m) => m.cv > cv);
  return acima ? { motor: acima, arredondado: true } : undefined;
}

export function condicionadorDaTabela(t: TabelasDemanda, btu: number): { c: CondicionadorTabela; arredondado: boolean } | undefined {
  const exato = t.condicionadores.find((c) => c.btu === btu);
  if (exato) return { c: exato, arredondado: false };
  const acima = t.condicionadores.find((c) => c.btu > btu);
  return acima ? { c: acima, arredondado: true } : undefined;
}

// ─── Cálculo ─────────────────────────────────────────────────────────────────

/**
 * Carga instalada (kW) e demanda (kVA) — DIS-NOR-030 Rev. 07, itens 6.26 e 6.27.
 * D = a + b + c + d + e + f + g + h + i + j (+ k: "outros", FD 1,00 — não previsto na fórmula da norma).
 */
export function calcularDemanda(c: CargasPadrao, t: TabelasDemanda): ResultadoDemanda {
  const uso = c.uso ?? "residencial";
  const itens = c.itens ?? [];
  const linhas: LinhaCalculo[] = [];
  const avisos: Aviso[] = [];
  let cargaW = 0;

  const dobrar = (grupo: GrupoDemanda, descricao: string, cW: number, fd: number, fp: number) => {
    const demandaVA = fp > 0 ? (cW * fd) / fp : 0;
    linhas.push({ grupo, descricao, cargaW: cW, fd, fp, demandaVA });
    return demandaVA;
  };
  const doTipo = (...tipos: TipoCarga[]) => itens.filter((i) => tipos.includes(i.tipo) && qtdDe(i) > 0);
  const watts = (i: ItemCarga, padrao?: number): number => {
    const w = i.potW ?? padrao;
    if (w == null) {
      avisos.push({ nivel: "aviso", texto: `Informe a potência (W) de "${i.descricao || i.tipo}".` });
      return 0;
    }
    return w;
  };

  // ── a) iluminação e tomadas ────────────────────────────────────────────────
  if (uso === "residencial") {
    const r = cargaTomadasIlumResidencial(c, t);
    avisos.push(...r.avisos);
    const w = r.tomadasW + r.ilumW;
    cargaW += w;
    if (w > 0) dobrar("a", "Tomadas e iluminação (residencial)", w, fatorPorQtd(t.fdTomadasIlumRes, w / 1000), 1);
  } else {
    const ilum: Array<[string, number | undefined, number]> = [
      ["Iluminação incandescente/mista/reatores", c.ilumIncW, t.fp.iluminacao.incandescente],
      ["Iluminação fluorescente/néon/vapor de sódio", c.ilumFluorW, t.fp.iluminacao.fluorescente],
      ["Iluminação LED/fluorescente compacta", c.ilumLedW, t.fp.iluminacao.led],
    ];
    const tom = c.tomadasW ?? 0;
    const catKey = c.categoriaT22 ?? (uso === "industrial" ? "industrias" : "bancoLoja");
    const cat = t.tabela22[catKey];
    const ilumVA = soma(ilum.map(([, w, fp]) => (w ?? 0) / fp));
    const ilumW = soma(ilum.map(([, w]) => w ?? 0));
    const tomVA = tom / t.fp.tomadas;
    cargaW += ilumW + tom;
    let demVA = 0;
    let fdEf = 1;
    if (cat && "split" in cat.fd) {
      demVA = ilumVA * cat.fd.split.ilum + tomVA * cat.fd.split.tom;
    } else if (cat && "faixas" in cat.fd) {
      const totalVA = ilumVA + tomVA;
      let resta = totalVA;
      let ant = 0;
      for (const [limKva, fd] of cat.fd.faixas) {
        const fatia = Math.min(resta, (limKva - ant) * 1000);
        if (fatia <= 0) break;
        demVA += fatia * fd;
        resta -= fatia;
        ant = limKva;
      }
    } else demVA = ilumVA + tomVA;
    const totalVA = ilumVA + tomVA;
    fdEf = totalVA > 0 ? demVA / totalVA : 1;
    if (ilumW + tom > 0) {
      linhas.push({
        grupo: "a",
        descricao: `Iluminação e tomadas — ${cat?.rotulo ?? "declarado"}`,
        cargaW: ilumW + tom,
        fd: arred(fdEf, 4),
        fp: totalVA > 0 ? arred((ilumW + tom) / totalVA, 4) : 1,
        demandaVA: demVA,
      });
    } else avisos.push({ nivel: "aviso", texto: "Informe a iluminação e as tomadas declaradas (W)." });
  }

  // ── b) chuveiros, torneiras, aquecedores de passagem, ferros ───────────────
  {
    const its = doTipo("chuveiro", "torneira", "ferro", "aquecedorPassagem");
    const n = soma(its.map(qtdDe));
    const w = soma(its.map((i) => qtdDe(i) * watts(i, i.tipo === "aquecedorPassagem" ? undefined : t.eletrodomesticosW[i.tipo as "chuveiro" | "torneira" | "ferro"])));
    cargaW += w;
    if (n > 0) {
      const fd = uso === "industrial" ? 1 : fatorPorQtd(t.fdChuveiros, n);
      dobrar("b", `Chuveiros/torneiras/aquecedores/ferros (${n} aparelho${n > 1 ? "s" : ""})`, w, fd, 1);
    }
  }
  // ── c) boiler ──────────────────────────────────────────────────────────────
  {
    const its = doTipo("boiler");
    const n = soma(its.map(qtdDe));
    const w = soma(its.map((i) => qtdDe(i) * watts(i)));
    cargaW += w;
    if (n > 0) dobrar("c", `Aquecedor central/acumulação (${n})`, w, fatorPorQtd(t.fdBoiler, n), 1);
  }
  // ── d) secadora, lavadoras, micro-ondas, forno elétrico ────────────────────
  {
    const its = doTipo("secadora", "lavarRoupas", "lavaLouca", "microondas", "fornoEletrico");
    const n = soma(its.map(qtdDe));
    const w = soma(its.map((i) => qtdDe(i) * watts(i, t.eletrodomesticosW[i.tipo as keyof typeof t.eletrodomesticosW])));
    cargaW += w;
    if (n > 0) dobrar("d", `Secadora/lavadoras/micro-ondas/forno (${n})`, w, fatorPorQtd(t.fdGrupoD, n), t.fp.grupoD);
  }
  // ── e) fogões elétricos ────────────────────────────────────────────────────
  {
    const its = doTipo("fogaoEletrico");
    const n = soma(its.map(qtdDe));
    const w = soma(its.map((i) => qtdDe(i) * watts(i)));
    cargaW += w;
    if (n > 0) dobrar("e", `Fogões elétricos (${n})`, w, fatorPorQtd(t.fdFogoes, n), 1);
  }
  // ── f) condicionadores de ar ───────────────────────────────────────────────
  {
    const its = doTipo("arCondicionado");
    const n = soma(its.map(qtdDe));
    let wTot = 0;
    let vaTot = 0;
    for (const i of its) {
      const q = qtdDe(i);
      const ref = i.btu ? condicionadorDaTabela(t, i.btu) : undefined;
      if (ref?.arredondado) avisos.push({ nivel: "info", texto: `Ar-condicionado de ${i.btu} BTU/h: usada a linha de ${ref.c.btu} BTU/h da Tabela 11.` });
      const w = i.potW ?? ref?.c.w;
      const va = ref?.c.va ?? (w != null ? w / 0.85 : undefined);
      if (w == null || va == null) {
        avisos.push({ nivel: "aviso", texto: "Informe a capacidade (BTU/h) do ar-condicionado." });
        continue;
      }
      wTot += q * w;
      vaTot += q * va;
    }
    cargaW += wTot;
    if (n > 0 && vaTot > 0) {
      const tab = uso === "residencial" ? t.fdArResidencial : t.fdArComercial;
      const fd = c.arCentral ? 1 : fatorPorQtd(tab, n);
      // demanda já em VA (Tabela 11): fp = 1 sobre a coluna VA
      linhas.push({ grupo: "f", descricao: `Condicionadores de ar (${n})`, cargaW: wTot, fd, fp: wTot > 0 ? arred(wTot / vaTot, 4) : 1, demandaVA: vaTot * fd });
    }
  }
  // ── g) motores ─────────────────────────────────────────────────────────────
  let maiorMotorTri: MotorMaior | undefined;
  let maiorMotorMono: MotorMaior | undefined;
  {
    const motores: Array<{ va: number; w: number; cv: number; tri: boolean }> = [];
    for (const i of doTipo("motor")) {
      const tri = !!i.trifasico;
      const cv = i.cv ?? 0;
      const ref = cv > 0 ? motorDaTabela(t, cv, tri) : undefined;
      if (!ref && i.potW == null) {
        avisos.push({ nivel: "aviso", texto: `Informe a potência (cv) do motor${i.descricao ? ` "${i.descricao}"` : ""}.` });
        continue;
      }
      if (ref?.arredondado) avisos.push({ nivel: "info", texto: `Motor de ${cv} cv ${tri ? "trifásico" : "monofásico"}: usada a linha de ${ref.motor.cv} cv da Tabela ${tri ? 19 : 18}.` });
      const w = i.potW ?? ref!.motor.w;
      const va = i.potW != null ? i.potW / (i.fp ?? t.fp.motorPadrao) : ref!.motor.va;
      for (let k = 0; k < qtdDe(i); k++) motores.push({ va, w, cv: cv || ref?.motor.cv || 0, tri });
    }
    if (motores.length) {
      motores.sort((a, b) => b.va - a.va);
      const wTot = soma(motores.map((m) => m.w));
      cargaW += wTot;
      const vaTot = soma(motores.map((m, idx) => m.va * (idx === 0 ? t.fdMotores.maior : t.fdMotores.demais)));
      const vaBruto = soma(motores.map((m) => m.va));
      linhas.push({
        grupo: "g",
        descricao: `Motores (${motores.length}): maior ${motores[0].cv} cv ${motores[0].tri ? "trif." : "monof."} (FD ${String(t.fdMotores.maior).replace(".", ",")}), demais (FD ${String(t.fdMotores.demais).replace(".", ",")})`,
        cargaW: wTot,
        fd: vaBruto > 0 ? arred(vaTot / vaBruto, 4) : 1,
        fp: wTot > 0 ? arred(wTot / vaBruto, 4) : 1,
        demandaVA: vaTot,
      });
      const tri = motores.filter((m) => m.tri).sort((a, b) => b.cv - a.cv)[0];
      const mono = motores.filter((m) => !m.tri).sort((a, b) => b.cv - a.cv)[0];
      if (tri) maiorMotorTri = { cv: tri.cv, trifasico: true };
      if (mono) maiorMotorMono = { cv: mono.cv, trifasico: false };
    }
  }
  // ── h) equipamentos especiais ──────────────────────────────────────────────
  {
    const esp: Array<{ va: number; w: number; desc: string }> = [];
    for (const i of doTipo("equipEspecial")) {
      const w = watts(i);
      const fp = i.fp ?? 1;
      if (!i.fp) avisos.push({ nivel: "info", texto: `Equipamento especial "${i.descricao || "sem nome"}": fator de potência não informado (usado 1,00); informe o da placa.` });
      for (let k = 0; k < qtdDe(i); k++) esp.push({ va: w / fp, w, desc: i.descricao ?? "" });
    }
    if (esp.length) {
      esp.sort((a, b) => b.va - a.va);
      const wTot = soma(esp.map((e) => e.w));
      cargaW += wTot;
      const vaTot = soma(esp.map((e, idx) => e.va * (idx === 0 ? t.fdEspeciais.maior : t.fdEspeciais.demais)));
      const vaBruto = soma(esp.map((e) => e.va));
      linhas.push({
        grupo: "h",
        descricao: `Equipamentos especiais (${esp.length}): maior (FD ${String(t.fdEspeciais.maior).replace(".", ",")}), demais (FD ${String(t.fdEspeciais.demais).replace(".", ",")})`,
        cargaW: wTot,
        fd: vaBruto > 0 ? arred(vaTot / vaBruto, 4) : 1,
        fp: wTot > 0 ? arred(wTot / vaBruto, 4) : 1,
        demandaVA: vaTot,
      });
    }
  }
  // ── i) bombas e hidromassagem ──────────────────────────────────────────────
  {
    const its = doTipo("bomba");
    const n = soma(its.map(qtdDe));
    const w = soma(its.map((i) => qtdDe(i) * watts(i)));
    cargaW += w;
    if (n > 0) dobrar("i", `Bombas e hidromassagem (${n})`, w, fatorPorQtd(t.fdBombas, n), 1);
  }
  // ── j) estações de recarga de veículo elétrico ─────────────────────────────
  let veW = 0;
  {
    const its = doTipo("veiculoEletrico");
    const n = soma(its.map(qtdDe));
    let vaTot = 0;
    let wTot = 0;
    for (const i of its) {
      const w = i.potW ?? t.veDefaultW;
      wTot += qtdDe(i) * w;
      vaTot += (qtdDe(i) * w) / (i.fp ?? 1);
    }
    cargaW += wTot;
    veW = wTot;
    if (n > 0) {
      const fd = c.veColetivo ? 1 : fatorPorQtd(t.fdVE, n);
      linhas.push({ grupo: "j", descricao: `Recarga de veículo elétrico (${n})`, cargaW: wTot, fd, fp: wTot > 0 ? arred(wTot / vaTot, 4) : 1, demandaVA: vaTot * fd });
    }
  }
  // ── k) outros aparelhos ≥ 1.000 W (fora da fórmula da norma) ───────────────
  {
    const its = doTipo("outro");
    const w = soma(its.map((i) => qtdDe(i) * watts(i)));
    cargaW += w;
    if (w > 0) {
      dobrar("k", "Outros aparelhos (FD 1,00 — não previsto na fórmula da norma)", w, 1, 1);
      avisos.push({ nivel: "info", texto: "“Outros aparelhos” entram na carga instalada e na demanda com FD 1,00 (a fórmula da norma não os prevê); confirme com a distribuidora." });
    }
  }

  const parcelasKva: Partial<Record<GrupoDemanda, number>> = {};
  for (const l of linhas) parcelasKva[l.grupo] = (parcelasKva[l.grupo] ?? 0) + l.demandaVA / 1000;
  const demandaKva = soma(linhas.map((l) => l.demandaVA)) / 1000;
  const cargaInstaladaKw = cargaW / 1000;

  avisos.push(...avisosLimites(c, t, itens, cargaInstaladaKw, veW));
  return { cargaInstaladaKw, demandaKva, parcelasKva, linhas, maiorMotorTri, maiorMotorMono, avisos };
}

function avisosLimites(c: CargasPadrao, t: TabelasDemanda, itens: ItemCarga[], cargaKw: number, veW: number): Aviso[] {
  const out: Aviso[] = [];
  const L = t.limites;
  const uso = c.uso ?? "residencial";
  if (cargaKw > L.cargaMaxKw) {
    out.push({ nivel: "erro", texto: `Carga instalada de ${cargaKw.toFixed(1)} kW acima de ${L.cargaMaxKw} kW: fora do escopo da ${t.fonte.split(" Rev")[0]} (atendimento em média tensão).` });
  } else if ((uso === "residencial" || uso === "comercial") && cargaKw > L.estudoRedeKw) {
    out.push({ nivel: "aviso", texto: `Carga acima de ${L.estudoRedeKw} kW: ligação "significativa" — a distribuidora faz estudo da rede (6.17.2).` });
  }
  if (veW / 1000 > 0 && cargaKw > L.estudoVeKw) out.push({ nivel: "aviso", texto: `Com estação de recarga, carga total acima de ${L.estudoVeKw} kW exige estudo da rede (6.26.4.2). Informe a recarga à distribuidora (6.1.4.5).` });
  const emFaixa = cargaKw >= L.perturbadorFaixaKw[0] && cargaKw <= L.perturbadorFaixaKw[1];
  const perturb: string[] = [];
  for (const i of itens) {
    if (qtdDe(i) <= 0) continue;
    if (i.tipo === "motor" && i.trifasico && (i.cv ?? 0) > L.motorTrifPerturbadorCv) perturb.push(`motor trifásico de ${i.cv} cv (> ${L.motorTrifPerturbadorCv} cv)`);
    if (i.tipo === "equipEspecial") {
      const kva = (i.potW ?? 0) / 1000 / (i.fp ?? 1);
      const d = (i.descricao ?? "").toLowerCase();
      if (/solda/.test(d)) {
        const lim = L.soldaTransfKva[t.tensaoPadrao];
        if (kva > lim) perturb.push(`máquina de solda a transformador de ${kva.toFixed(1)} kVA (> ${lim} kVA)`);
      }
      if (/raio/.test(d) && kva > L.raiosXKva) perturb.push(`aparelho de raios-X de ${kva.toFixed(1)} kVA (> ${L.raiosXKva} kVA)`);
    }
  }
  if (perturb.length) {
    out.push({
      nivel: emFaixa ? "erro" : "aviso",
      texto: `Equipamento que pode prejudicar a qualidade do fornecimento (6.2.3): ${perturb.join("; ")}.${emFaixa ? " Com carga entre 50 e 75 kW o atendimento passa a ser em média tensão (6.2.2)." : " Consulte a distribuidora."}`,
    });
  }
  return out;
}

// ─── Enquadramento em categoria ──────────────────────────────────────────────

export type TensaoNominal = "220/127" | "230/115" | "380/220";

/** Lê a tensão digitada ("380/220 V", "220/127", "230/115 V"…); padrão = a do pacote. */
export function parseTensao(txt: string | undefined, padrao: TensaoNominal): TensaoNominal {
  if (!txt) return padrao;
  if (txt.includes("380")) return "380/220";
  if (txt.includes("230")) return "230/115";
  if (txt.includes("220") || txt.includes("127")) return "220/127";
  return padrao;
}

export interface Enquadramento {
  fases: 1 | 2 | 3;
  tensao: TensaoNominal;
  categoria?: CategoriaPadrao;
  /** Critério usado: carga instalada (mono/bifásico) ou demanda (trifásico). */
  criterio: "carga" | "demanda";
  valor: number;
  /** Por que não coube / observações. */
  motivo?: string;
}

function motorOk(cat: CategoriaPadrao, fases: 1 | 2 | 3, tri?: MotorMaior, mono?: MotorMaior): boolean {
  if (tri) {
    const lim = cat.limMotorCv.tf;
    if (lim == null || tri.cv > lim) return false;
  }
  if (mono) {
    // monofásico: fase-neutro (conservador); em ligação bifásica, fase-fase
    const lim = fases === 2 ? (cat.limMotorCv.ff ?? cat.limMotorCv.fn) : cat.limMotorCv.fn;
    if (lim == null || mono.cv > lim) return false;
  }
  return true;
}

/** Procura a menor categoria que atende carga, demanda e maior motor, para uma tensão/fases. */
export function enquadrar(res: ResultadoDemanda, t: TabelasDemanda, tensao: TensaoNominal, fases: 1 | 2 | 3, rural = false): Enquadramento {
  const trif = fases === 3;
  const valor = trif ? res.demandaKva : res.cargaInstaladaKw;
  const base: Enquadramento = { fases, tensao, criterio: trif ? "demanda" : "carga", valor };
  const cands = t.categorias.filter((c) => c.tensao === tensao && c.fases === fases && (rural || !c.rural));
  if (!cands.length) return { ...base, motivo: `${tensao} V não tem categoria ${fases === 1 ? "monofásica" : fases === 2 ? "bifásica" : "trifásica"} no pacote${rural ? "" : " (as rurais exigem a marcação “cliente rural”)"}.` };
  const tri = res.maiorMotorTri;
  const mono = res.maiorMotorMono;
  let barrouMotor = false;
  for (const cat of cands) {
    const cargaOk = res.cargaInstaladaKw <= cat.cargaMaxKw + 1e-9;
    const demOk = !trif || cat.demandaMaxKva == null || res.demandaKva <= cat.demandaMaxKva + 1e-9;
    if (!cargaOk || !demOk) continue;
    if (!motorOk(cat, fases, tri, mono)) {
      barrouMotor = true;
      continue;
    }
    return { ...base, categoria: cat };
  }
  const ult = cands[cands.length - 1];
  return {
    ...base,
    motivo: barrouMotor
      ? "O maior motor excede o limite das categorias que atendem a carga/demanda."
      : trif
        ? `Acima do limite da maior categoria (${ult.id}: ${ult.demandaFaixa ?? ult.cargaFaixa}).`
        : `Carga acima do limite da maior categoria ${fases === 1 ? "monofásica" : "bifásica"} (${ult.id}: ${ult.cargaFaixa} kW) — ligação trifásica.`,
  };
}

/** Enquadramento nas 3 ligações possíveis (1, 2 e 3 fases) na tensão dada. */
export function enquadrarTodas(res: ResultadoDemanda, t: TabelasDemanda, tensao: TensaoNominal, rural = false): Enquadramento[] {
  return ([1, 2, 3] as const).map((f) => enquadrar(res, t, tensao, f, rural));
}
