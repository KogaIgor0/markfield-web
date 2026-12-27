import { describe, expect, it } from "vitest";
import { projetoVazio } from "./model";
import { adicionarPonto } from "./edicao";
import { verificarPadrao, verificarPadroes } from "./padrao";
import { PACK_ELEKTRO } from "../packs/elektro";
import { modelarRede } from "./rede";
import { resumoMateriais } from "./materiais";

const LAT = -20.0, LNG = -49.0;
const aLeste = (m: number) => ({ lat: LAT, lng: LNG + m / 104500 }); // ~1° lng = 104,5 km nesta latitude

describe("padrão de entrada", () => {
  it("pacote Elektro traz o limite de 30 m", () => {
    expect(PACK_ELEKTRO.normas.distMaxTrafoPadraoM).toBe(30);
  });
  it("não recebe número e não entra na rede nem nos postes do quantitativo", () => {
    let p = projetoVazio("t");
    const t = adicionarPonto(p, "transformador", { lat: LAT, lng: LNG });
    p = t.projeto;
    const a = adicionarPonto(p, "padraoEntrada", aLeste(20));
    p = a.projeto;
    expect(p.pontos.find((x) => x.id === a.id)!.numero).toBeUndefined();
    // o próximo poste continua a sequência sem pular número
    const q = adicionarPonto(p, "postePropostoo", aLeste(60));
    expect(q.projeto.pontos.find((x) => x.id === q.id)!.numero).toBe("2");
    const rede = modelarRede(q.projeto);
    expect(rede.postes.has(a.id)).toBe(false);
    expect(resumoMateriais(q.projeto, new Map(), null, 0).postes).toBe(2); // trafo + poste (padrão fora)
  });
  it("mede ao trafo mais próximo: dentro e fora do limite", () => {
    let p = projetoVazio("t");
    p = adicionarPonto(p, "transformador", { lat: LAT, lng: LNG }).projeto;
    p = adicionarPonto(p, "transformadorExistente", aLeste(300)).projeto;
    const dentro = adicionarPonto(p, "padraoEntrada", aLeste(20));
    const v1 = verificarPadrao(dentro.projeto, dentro.projeto.pontos.at(-1)!, 30);
    expect(v1.ok).toBe(true);
    expect(v1.distanciaM).toBeGreaterThan(18);
    expect(v1.distanciaM).toBeLessThan(22);
    const fora = adicionarPonto(p, "padraoEntrada", aLeste(45));
    const v2 = verificarPadroes(fora.projeto, 30).get(fora.id)!;
    expect(v2.ok).toBe(false);
    expect(v2.trafoExistente).toBe(false);
  });
  it("sem transformador: ok = null", () => {
    const r = adicionarPonto(projetoVazio("t"), "padraoEntrada", { lat: LAT, lng: LNG });
    expect(verificarPadroes(r.projeto, 30).get(r.id)!.ok).toBeNull();
  });
});
