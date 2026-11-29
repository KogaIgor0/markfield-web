/**
 * Declarações de tipo para pacotes transitivos sem types bundled.
 * Usados em MapCanvas.tsx para leitura direta de tiles PMTiles.
 */

declare module "@mapbox/vector-tile" {
  export interface VTPoint {
    x: number;
    y: number;
  }
  export class VectorTileFeature {
    /** 1=Point, 2=LineString, 3=Polygon */
    type: 1 | 2 | 3;
    properties: Record<string, string | number | boolean | null>;
    loadGeometry(): VTPoint[][];
  }
  export class VectorTileLayer {
    length: number;
    feature(i: number): VectorTileFeature;
  }
  export class VectorTile {
    constructor(pbf: unknown);
    layers: Record<string, VectorTileLayer | undefined>;
  }
}

declare module "pbf" {
  class Pbf {
    constructor(buf?: ArrayBuffer | Uint8Array | number);
    pos: number;
    type: number;
    buf: Uint8Array;
  }
  export default Pbf;
}
