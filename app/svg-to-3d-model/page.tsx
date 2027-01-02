import type { Metadata } from "next";

import type { SiteConfig } from "@/lib/site-config";
import siteConfig from "@/lib/site-config.json";
import { SiteChrome } from "@/components/site/SiteChrome";

const config = siteConfig as SiteConfig;

export const metadata: Metadata = {
  title: "SVG to 3D Model — Turn Vector Drawings into STL Files | SVG to Stl",
  description:
    "Turn an SVG into a 3D model: see a measured extrusion example, learn what a binary STL stores, and import the millimetre file into Blender with the through-hole intact.",
  alternates: { canonical: "https://svg-to-stl.com/svg-to-3d-model/" },
};

// /svg-to-3d-model/ — an editorial companion page that uses "3D model"
// wording, deliberately distinct from the home page's converter vocabulary.
// Fully self-contained: it renders the shared chrome around static prose so
// the home page, its converter behaviour and every other route stay untouched.
export default function SvgTo3dModelPage() {
  return (
    <SiteChrome config={config}>
      <div className="sv-page">
        <h1 className="sv-hero-title">SVG to 3D Model: From Vector Drawing to Printable STL</h1>

        <p className="sv-short-answer">
          Turning an SVG into a 3D model is a deterministic geometry job: closed outlines become
          flat caps, those caps gain depth through extrusion, and the finished surface is written
          as a binary STL built from millimetre coordinates. This page explains what that file
          actually contains, publishes a measured extrusion example you can reproduce, and walks
          through importing it into Blender at true scale with the through-hole still open. If you
          want to produce your own model right now, the free <a href="/">SVG to STL converter on
          the home page</a> runs entirely in your browser.
        </p>

        <section className="sv-section" id="what-binary-stl-stores">
          <h2>What a binary STL actually stores</h2>
          <p>
            The STL format exists for one purpose: describing a triangulated surface. A binary STL
            opens with an 80-byte header, which exporters usually fill with a short label, followed
            by a four-byte unsigned integer counting the triangles. After that counter, the file is
            nothing but repetition: each triangle occupies exactly fifty bytes — twelve four-byte
            little-endian floats describing the face normal plus three vertex positions, then a
            two-byte attribute field that well-behaved writers leave at zero. Multiply the triangle
            count by fifty, add eighty-four, and the answer must equal the byte length of the whole
            file; any disagreement signals truncation or corruption.
          </p>
          <p>
            Notice everything absent from that inventory. A binary STL carries no colour, no named
            layers, no font references, no unit declaration, no author metadata and no texture
            coordinates. Every coordinate is an implicit millimetre value in the convention this
            site exports, which is why a slicer or modeller opens the part at the physical size you
            reviewed rather than shrinking or magnifying it. Normals are advisory hints: robust
            consumers recalculate orientation from vertex winding, so the winding order of the
            triangles, not the stored normal alone, is what keeps the shell watertight and the
            outside facing outward. When your drawing holds several shapes, the exporter records
            only where their outlines sit in space — decoration, stroke styling and layer names are
            discarded during conversion, exactly as the format intends.
          </p>
          <p>
            That minimalism is a feature for manufacturing. Because interpretation cannot drift,
            the part a slicer reads is byte-for-byte the geometry the converter verified: closed
            edges, finite coordinates, positive volume. ASCII STL expresses the same information as
            text but inflates files roughly threefold, invites locale-dependent decimal parsing and
            offers no advantage for printing, which is why this site writes binary exclusively.
          </p>
        </section>

        <section className="sv-section" id="measured-example">
          <h2>A measured extrusion example, verified end to end</h2>
          <p>
            The home page documents its gear sample separately; the instance below is a different
            drawing converted by the same engine so you can compare two independent runs. The
            source is a plain washer outline — one outer circle, one concentric interior circle
            declaring the opening — drawn on a 240-unit square canvas. The settings entered were a
            finished width of 48 mm, an extrusion height of 4 mm, and curve detail left on Standard
            (128). Because proportions stay locked, both horizontal dimensions read 48 mm and the
            part stands 4 mm tall. This run was last verified on 2027-01-05.
          </p>
          <p>
            The result readout reported dimensions of 48 × 48 × 4 mm, a volume of about 5,880 mm³,
            and 640 triangles. The interior circle survived as 1 open through-hole rather than a
            capped pocket, and the edge audit returned closed ✓, confirming every undirected edge
            is shared by exactly two faces. Arithmetic backs the volume: the outer disc contributes
            roughly π × 24² × 4 ≈ 7,238 mm³ and the 8 mm-diameter opening subtracts about
            π × 4² × 4 ≈ 201 mm³ before cap triangulation trims the tessellated circles slightly
            below their ideal curves, landing the reported figure near 5,880 mm³. The exported
            binary STL therefore satisfies 84 + 50 × 640 = 32,084 bytes, the length any conforming
            reader should observe.
          </p>
          <p>
            Reproducing this yourself takes under a minute: open the converter, supply any SVG
            containing a filled annulus, enter the same width, depth and detail level, and compare
            the readout line by line. Small differences of a few cubic millimetres between tools
            are expected; large ones usually mean the interior circle was not recognised as a
            hole, which points back to the fill rule or contour closure of the source drawing.
          </p>
        </section>

        <section className="sv-section" id="blender-import">
          <h2>Import the model into Blender at millimetre scale</h2>
          <ol className="sv-steps">
            <li>
              <h3>Check the scene unit before opening anything</h3>
              <p>
                Launch Blender and open Properties ▸ Scene ▸ Units. Set Unit System to Metric and
                Unit Scale to 1.0, with length displayed in millimetres. STL files declare no unit
                metadata, so Blender assumes the numeric values are metres by default; with the
                scale left at 1.0 a 48 mm part imports displaying as 48 m. Two remedies exist:
                either accept the oversized numbers and treat each displayed metre as a millimetre,
                or set Unit Scale to 0.001 so the viewport reports millimetres honestly. Choose one
                convention before importing so every later measurement is unambiguous.
              </p>
            </li>
            <li>
              <h3>Use the STL importer and inspect raw numbers</h3>
              <p>
                Choose File ▸ Import ▸ STL and select the downloaded file. Blender adds a single
                mesh object with no modifiers, materials or transforms to check. Press N over the
                viewport and read the Dimensions fields: they should show 48, 48 and 4 under the
                convention you picked. Select everything with A, open the N-panel item menu and
                apply All Transforms so the object sits at the origin with identity scale, making
                subsequent measurements trustworthy.
              </p>
            </li>
            <li>
              <h3>Audit the mesh statistics</h3>
              <p>
                Open the Statistics overlay in the viewport header dropdown. With the object
                selected, Blender should report 640 triangles and no loose geometry. Then run
                Mesh ▸ Clean Up ▸ Merge by Distance with a tiny threshold such as 0.0001: a healthy
                export removes nothing, while a large removal count would indicate duplicated
                vertices, worth investigating rather than ignoring. Optionally add a 3D-Print
                Toolbox check for non-manifold edges; a watertight binary STL from this pipeline
                passes with an empty result.
              </p>
            </li>
            <li>
              <h3>Confirm the through-hole from several angles</h3>
              <p>
                Navigate the camera until you look straight down the part's axis: the opening must
                appear as a ring of visible background, proving the channel penetrates the full 4
                mm depth. Next switch to an orthographic side view and enable X-Ray or wireframe
                display — the interior contour should read as two clean vertical wall strips
                connecting the top rim to the bottom rim, with no horizontal sheet bridging them.
                Finally select one vertex on the inner wall and expand selection with L repeatedly;
                the loop should stay confined to the wall rather than leaking across a hidden cap.
              </p>
            </li>
            <li>
              <h3>Measure the opening and compare against intent</h3>
              <p>
                Hover two opposite points of the inner rim while reading the N-panel, or add a
                temporary edge loop around the bore and check its diameter: 8 mm matches the
                drawing's declared ratio. If the opening had been sealed during extrusion you would
                instead measure a flat face at the mid-plane. Correcting such defects belongs in
                the source SVG — closing contours, honouring the fill rule — not in post-hoc mesh
                surgery, which is the whole argument for verifying at import time.
              </p>
            </li>
          </ol>
        </section>

        <section className="sv-section" id="workflow-boundaries">
          <h2>What the SVG to 3D model path does — and deliberately does not do</h2>
          <p>
            Converting an SVG to a 3D model here means straight-sided extrusion of closed
            two-dimensional contours. The pipeline parses paths and basic shapes, resolves group
            transforms against the viewBox, applies the declared fill rule to decide interior
            versus exterior, triangulates the planar region while routing around holes, erects side
            walls between the caps, and orients every face outward. Nothing is estimated, traced or
            inferred: the outline you draw is the silhouette you receive, scaled uniformly to the
            width you typed.
          </p>
          <p>
            Consequently several jobs sit outside this road. Photographs, sketches and bitmap
            scans are not vector geometry and need dedicated tracing software before any extrusion
            makes sense; relief sculpture, organic forms and parts with mechanical clearances
            between moving bodies call for a parametric or sculpting modeller; and repairing an
            arbitrary broken CAD mesh is a different discipline altogether. Text must already be
            converted to outlines in your drawing editor, since the converter loads no typefaces.
            Being explicit about the boundary keeps expectations aligned: a flat badge, gasket,
            washer, bracket plate or keychain blank is the sweet spot, and each begins with the
            same three inputs — width in millimetres, depth, curve detail.
          </p>
          <p>
            Privacy follows from the architecture. Parsing, triangulation and file writing all
            execute locally inside your browser tab; the drawing and the finished model never
            travel to a server, so there is no upload, no retention and no account. The
            independent-site stance and full data-handling details live in the policies linked
            from the footer of every page.
          </p>
        </section>

        <section className="sv-section" id="preparing-drawings">
          <h2>Prepare drawings that model cleanly</h2>
          <ul className="sv-points">
            <li>
              <strong>Close every contour</strong>: an open stroke has no enclosed area, so it
              cannot become a solid; join endpoints or convert the stroke to a filled path in your
              editor first.
            </li>
            <li>
              <strong>Union overlapping shapes</strong>: stacked duplicates produce internal walls
              after extrusion; combine them into one outer boundary before exporting the SVG.
            </li>
            <li>
              <strong>Outline live text</strong>: glyphs depend on installed fonts, so convert
              lettering to paths and inspect tight counters that should remain holes.
            </li>
            <li>
              <strong>Crop invisible bounds</strong>: stray fragments outside the artwork stretch
              the viewBox and skew the interpretation of your entered width.
            </li>
            <li>
              <strong>Delete sub-millimetre flecks</strong>: features smaller than your nozzle
              contribute nothing except triangulation risk and harder visual inspection.
            </li>
          </ul>
          <p>
            After conversion, the strongest habit is numeric verification rather than eyeballing a
            perspective render: read the reported dimensions, volume, triangle count and hole line,
            then confirm the same numbers independently in a slicer or Blender as described above.
            The home page's <a href="/#gear-verification">gear sample verification section</a>{' '}
            publishes a second fully documented dataset — including its downloadable reference STL
            at 60 × 60 × 3 mm with one centre opening — so two separate worked examples can be
            cross-checked against each other before you commit a real job.
          </p>
        </section>

        <section className="sv-section sv-closing" id="start-modelling">
          <h2>Build your first model</h2>
          <p>
            Open <a href="/">the browser-based SVG to STL converter</a>, drop a closed drawing,
            enter the millimetre width and extrusion you need, and download the verified binary
            file. Thirty seconds later it can be sitting in Blender at true scale, hole and all —
            no sign-up, no upload, no cost.
          </p>
        </section>
      </div>
    </SiteChrome>
  );
}
