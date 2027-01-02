# Gear reference STL (public/models/gear-reference.stl)

## Generation

The file is produced by the site's own conversion engine, `lib/svg-stl.ts`, from the exact gear drawing the home page sample button uses (12 teeth, centre hole, `fill-rule="evenodd"`), at the reference inputs:

- width 60 mm
- extrusion 3 mm
- curve detail Standard 128

```
node --experimental-strip-types scripts/generate-gear-reference-stl.mjs
```

The script refuses to write unless every invariant below passes, so the committed file is always a verified output of the engine, never hand-adjusted numbers.

## Verified invariants (checked before write)

- binary STL: byte length equals `84 + 50 × triangleCount`
- mesh is closed/manifold (every undirected edge shared by an even triangle count) and all coordinates are finite
- exactly 1 through-hole (the gear's centre hole)
- bounding box 60 × 60 × 3 mm
- signed volume positive and within 1% of 6,503 mm³

## Final verified stats to publish (from the passing run)

- triangles: 752
- signed volume: ≈ 6,503 mm³
- file size: 84 + 50 × 752 = 37,684 bytes
- bounding box: 60 × 60 × 3 mm
- through-holes: 1
- format: binary STL, millimetre coordinates

Record the exact printed volume from the script's final output next to this note when the artifact is committed; the home page gear-sample panel and the /svg-to-3d-model/ page cite these same numbers.
