# @ivanoats/water-routing

Finds the way by water between two points. It follows a network of navigable
water that you supply, goes under only the bridges your mast fits, looks for
water deep enough for your keel, and can cross shipping lanes at right angles.
It has no dependencies and runs in browsers and in Node.

It draws a line for planning. It is not for navigation.

```bash
npm install @ivanoats/water-routing
```

## Find a track

```js
import { buildMeshGraph, findTrack } from "@ivanoats/water-routing";

// GeoJSON lines. Two lines join where they share a coordinate exactly.
const line = (...coordinates) => ({
  type: "Feature", properties: {}, geometry: { type: "LineString", coordinates },
});
const water = buildMeshGraph({
  features: [
    line([0, 0], [0.05, 0], [0.1, 0]),
    line([0, 0], [0, 0.03], [0.1, 0.03], [0.1, 0]),
  ],
});

const result = findTrack(water, {
  from: { lon: 0, lat: 0 },
  to: { lon: 0.1, lat: 0 },
  spans: [{ id: "low-bridge", lon: 0.05, lat: 0, clearanceFeet: 40, opens: false }],
  airDraftFeet: 53,
});

if (result.status === "found") {
  result.coordinates; // [lon, lat] pairs, here the way round the bridge
  result.nm;          // its length in nautical miles
  result.spans;       // the spans it goes under
}
```

Build the graph once and reuse it. The other results are `"blocked"`, with the
spans that stand in the way, and `"none"`, when the network has no track
that fits. Two ends that share the same nearest point of the network also give
`"none"`, because there is no line to draw between them.

[salish-water-data](https://github.com/ivanoats/salish-nav-planner/tree/main/packages/salish-water-data)
has a network for the Salish Sea and the BC Inside Passage. It is not on npm.

## Options

| Option | What it does |
| --- | --- |
| `from`, `to` | Coordinates of the two ends. An end moves to the nearest water within two miles, unless you set `exact: true`. |
| `passages` | One list of positions per passage. The track comes within a mile of them all. |
| `spans` | Every bridge and cable in the area. A track within a quarter mile of one counts as passing it, unless the span sets its own `withinNm`. A span that `opens` stops a boat only if it sets `openClearanceFeet`, as a lift bridge should. Set `trackOnly` on a span that `expectedSpanIds` never covers. |
| `airDraftFeet` | Height that has to fit. Add your own margin, because the engine adds none. |
| `depthFeet` | Charted depth the boat needs. Add your own margin under the keel. See [Depths](#depths). |
| `expectedNm` | A published distance. A searched track must then be within 25% or 1 nm of it. |
| `expectedSpanIds` | Spans that another source says the track goes under. |
| `requiredSpanIds` | Spans that a track has to go under. |
| `reviewedSpanIds` | Allows only a line the network marks `reviewed`, between these exact ends. |
| `accepts` | Your own check on each line. |

If the shortest line already passes the checks, its length is not compared with
`expectedNm`.

A line's `segmentPenalties` property makes some of its segments cost more, by
segment index. Use it for shallow water. If the network has a `usLines` list of
line ids, a track between two ends with `region: "US"` keeps to those lines.

Set `shortcut: true` on a line that only saves distance, such as a straight one
across open water. A track uses these lines if they save at least half a mile
and 3% of its length, or if no track fits without them.

A network must not cross the 180° meridian.

## Depths

A line's `segmentDepths` property gives the charted depths along its segments, by
segment index. Each entry is the least depth in feet, the most depth or `null`,
the share of the segment that lies in that band and an optional start fraction
measured from the segment's first coordinate. For older entries without a
start, the whole segment must fit within the approaches for an exemption.
Traffic lanes can supply the same per-segment data under `railDepths` and
`crossingDepths`, keyed by the rail or crossing index.

```js
const depths = { 1: [[6, 12, 0.4, 0.1]] }; // 10% to 50% along the second segment
```

With `depthFeet` set:

- Water that may be shallower costs more, so the track takes a deeper way close
  by if there is one.
- Water that is shallower throughout is closed, except within half a mile of an
  end. If that leaves no track of about the expected length, the result is
  `"blocked"` with no spans.
- `result.shallows` lists the places where the chart does not promise enough
  water, with the least and most depth and the length.

A segment without an entry counts as deep, so an area with no depth data gives no
warning.

## Cross shipping lanes at right angles

```js
import { buildLaneNetwork, crossLanesSquarely } from "@ivanoats/water-routing";

const network = buildLaneNetwork(water, lanes);
const square = crossLanesSquarely(request, result.coordinates, network);
const coordinates = square?.coordinates ?? result.coordinates;
```

`lanes` holds the lanes with their direction of flow, the lines beside them, and
the square crossings. The `TrafficLanes` type describes it. The answer is `null`
if the track needs no change or if no better one fits.

## License

MIT
