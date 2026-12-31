# Changelog

## 0.2.0

Code written for 0.1.0 finds the same tracks on the same network. The one
addition to its results is a `shallows` list, which is empty unless you set
`depthFeet`.

### Added

- **Draft.** Set `depthFeet` on a request to look for water deep enough for the
  keel. Lines carry charted depths in `segmentDepths`, and lanes carry them in
  `railDepths` and `crossingDepths`. `shallows` lists the places where the chart
  does not promise enough water.
- **Shortcuts.** Mark a line `shortcut: true` if it only saves distance. A track
  uses it if it saves at least half a mile and 3%, or if nothing else fits.
- **Lift bridges.** `openClearanceFeet` on a span is its height when open. A
  taller boat is blocked. Without it, a span that `opens` never blocks.
- **Bridges close together.** `withinNm` on a span narrows how close a track has
  to come to count as passing it. `trackOnly` marks a span that
  `expectedSpanIds` never covers.
- `graphForDepth`, `greatestClearanceFeet`, and the types `DepthRun` and `Shallow`.

### Changed

- If a boat is too tall for the way through a passage you named, and the way
  round leaves that passage out, the result is `"blocked"` with the spans. It
  was `"none"`.

## 0.1.0

First release.
