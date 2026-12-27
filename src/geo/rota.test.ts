import { describe, expect, it } from "vitest";
import { buscarRota, chaveRota, simplificarRota } from "./rota";

describe("rota", () => {
  it("simplifica pontos alinhados", () => {
    const pts: [number, number][] = [[0, 0], [0.0001, 0.0001], [0.0002, 0.0002], [0.0003, 0.0003]];
    expect(simplificarRota(pts, 4)).toEqual([[0, 0], [0.0003, 0.0003]]);
  });
  it("lê a resposta do OSRM", async () => {
    const fake = async () => ({
      ok: true, status: 200,
      json: async () => ({ code: "Ok", routes: [{ distance: 1820, duration: 240, geometry: { coordinates: [[-46.8, -22.4], [-46.79, -22.41], [-46.78, -22.42]] } }] }),
    });
    const r = await buscarRota({ lat: -22.4, lng: -46.8 }, { lat: -22.42, lng: -46.78 }, fake);
    expect(r.distM).toBe(1820);
    expect(r.pts[0]).toEqual([-22.4, -46.8]);
    expect(r.chave).toBe(chaveRota({ lat: -22.4, lng: -46.8 }, { lat: -22.42, lng: -46.78 }));
  });
  it("erro amigável", async () => {
    await expect(buscarRota({ lat: 0, lng: 0 }, { lat: 1, lng: 1 }, async () => ({ ok: true, status: 200, json: async () => ({ code: "NoRoute" }) }))).rejects.toThrow(/Nenhuma rota/);
    await expect(buscarRota({ lat: 0, lng: 0 }, { lat: 1, lng: 1 }, async () => { throw new Error("x"); })).rejects.toThrow(/serviço de rotas/);
  });
});
