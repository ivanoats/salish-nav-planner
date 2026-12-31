type LonLat = readonly [number, number];

type SegmentDepths = Readonly<Record<number,
  readonly (readonly [least: number, most: number | null, share: number, start?: number])[]>>;

/** A GeoJSON network of navigable water. Pass it to `buildMeshGraph`. */
export declare const network: {
  readonly type: "FeatureCollection";
  readonly name: string;
  readonly metadata: Readonly<Record<string, unknown>>;
  /** IDs of the lines a trip between US harbours may use. */
  readonly usLines: readonly string[];
  readonly features: readonly {
    readonly type: "Feature";
    readonly geometry:
      | { readonly type: "LineString"; readonly coordinates: readonly LonLat[] }
      | { readonly type: "Point"; readonly coordinates: LonLat };
    readonly properties: Readonly<Record<string, unknown>> & {
      readonly segmentPenalties?: Readonly<Record<number, number>>;
      /**
       * Charted depths in US waters by segment index: the least and most feet at
       * low tide, the covered fraction and the start fraction. The most is null where
       * the chart gives none, as beside a rock. A segment without an entry is at
       * least 17 ft deep or has no charted depth.
       */
      readonly segmentDepths?: SegmentDepths;
      /** True for a straight line across open water that only saves distance. */
      readonly shortcut?: boolean;
    };
  }[];
};

/** Charted traffic separation schemes. Pass them to `buildLaneNetwork`. */
export declare const lanes: {
  readonly source: string;
  readonly areas: readonly { readonly flow: number; readonly ring: readonly LonLat[] }[];
  readonly rails: readonly (readonly LonLat[])[];
  readonly railDepths?: Readonly<Record<number, SegmentDepths>>;
  readonly crossingDepths?: Readonly<Record<number, SegmentDepths>>;
  readonly crossings: readonly (readonly LonLat[])[];
};

/** Bridges and overhead cables. Pass them to `findTrack` as `spans`. */
export declare const spans: readonly {
  readonly id: string;
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  /** Feet at mean high water, with the span closed. */
  readonly clearanceFeet: number;
  readonly opens: boolean;
  /** Feet with the span open, where that has a limit. */
  readonly openClearanceFeet?: number;
  readonly adjacentTo?: string;
  readonly alongside?: string;
  readonly withinNm?: number;
  readonly trackOnly?: boolean;
  readonly soleAccessTo?: readonly string[];
  readonly aliases?: readonly string[];
  readonly note?: string;
}[];

/** Passes where the tide decides when you go through. */
export declare const passes: readonly {
  readonly id: string;
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly lat: number;
  readonly lon: number;
  /** Direction a flood sets toward, in degrees true. */
  readonly floodDirectionDegrees: number | null;
  /** Rough peak spring rate in knots. */
  readonly maxKnots: number | null;
}[];
