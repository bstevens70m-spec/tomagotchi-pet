import React from "react";
// The glass of the winter room's window (five panes, traced from the art).
import windowMask from "./assets/window-mask-winter.png";
import "./snow.css";

// Pixel-art snow flurries, drawn in code: lots of tiny flakes in three
// depth layers, swirling as they fall. Far specks are faint and slower;
// near ones are a touch bigger, brighter and quicker.

// Shapes on a pixel grid (X = snow pixel).
const SHAPES = {
  speck: ["X"],
  dot: ["XX", "XX"],
  plus: [".X.", "XXX", ".X."],
};

const LAYERS = [
  { shape: "speck", px: 1.1, opacity: 0.7, dur: [6, 8], sway: [3, 6], drift: [-8, 22] },
  { shape: "dot", px: 0.8, opacity: 0.85, dur: [4.5, 6.5], sway: [4, 8], drift: [-6, 28] },
  { shape: "plus", px: 0.75, opacity: 1, dur: [3.5, 5], sway: [5, 10], drift: [0, 34] },
];

// Small seeded random so the flakes are the same on every load.
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
const lerp = ([a, b], t) => a + (b - a) * t;

function makeFlakes(counts, xRange, seed) {
  const r = rng(seed);
  const flakes = [];
  LAYERS.forEach((layer, li) => {
    for (let i = 0; i < counts[li]; i++) {
      const dur = lerp(layer.dur, r());
      flakes.push({
        layer: li,
        x0: lerp(xRange, r()),
        drift: lerp(layer.drift, r()),
        dur,
        delay: -r() * dur, // already mid-fall when the page opens
        sway: lerp(layer.sway, r()),
        swayDur: 0.9 + r() * 1.1, // quick little swirls
      });
    }
  });
  return flakes;
}

// The room window's glass spans roughly x 70-210 of the 280-unit room;
// outdoors the snow covers the whole frame and a bit past its sides.
const WINDOW_FLAKES = makeFlakes([34, 26, 14], [56, 206], 7);
const OUTDOOR_FLAKES = makeFlakes([70, 52, 26], [-30, 290], 11);

// Snow outside picks up the scene's light (bluish and dim at night).
const TINTS = {
  morning: { color: [214, 206, 240], amount: 0.2 },
  day: { color: [255, 255, 255], amount: 0 },
  evening: { color: [255, 186, 150], amount: 0.28 },
  night: { color: [92, 110, 170], amount: 0.45 },
};

function tintMatrix({ color, amount: a }) {
  const [r, g, b] = color.map((c) => ((c / 255) * a).toFixed(4));
  const k = (1 - a).toFixed(4);
  return `${k} 0 0 0 ${r}  0 ${k} 0 0 ${g}  0 0 ${k} 0 ${b}  0 0 0 1 0`;
}

// Each flake gets a soft blue-gray shadow one pixel down-right, so white
// snow still reads against a pale daytime sky.
function Shape({ name, px }) {
  const rows = SHAPES[name];
  const w = rows[0].length;
  const h = rows.length;
  const pixels = (dx, dy, fill) =>
    rows.flatMap((row, y) =>
      [...row].map((c, x) =>
        c === "X" ? (
          <rect
            key={`${fill}-${x}-${y}`}
            x={(x - w / 2 + dx) * px}
            y={(y - h / 2 + dy) * px}
            width={px + 0.04}
            height={px + 0.04}
            fill={fill}
          />
        ) : null
      )
    );
  return (
    <>
      {pixels(0.7, 0.7, "#8FA3C2")}
      {pixels(0, 0, "#FFFFFF")}
    </>
  );
}

// Rendered inside the room's <svg viewBox="0 0 280 280">. Indoors the
// window mask shows the snow only through the glass.
export default function Snow({ timeOfDay, outdoors = false }) {
  const tint = TINTS[timeOfDay] ?? TINTS.day;
  const flakes = outdoors ? OUTDOOR_FLAKES : WINDOW_FLAKES;
  return (
    <>
      <defs>
        <mask id="snow-glass" maskUnits="userSpaceOnUse" x="0" y="0" width="280" height="280">
          <image
            href={windowMask}
            x="0"
            y="0"
            width="280"
            height="280"
            style={{ imageRendering: "pixelated" }}
          />
        </mask>
        <filter
          id="snow-tint"
          filterUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="280"
          height="280"
          colorInterpolationFilters="sRGB"
        >
          <feColorMatrix type="matrix" values={tintMatrix(tint)} />
        </filter>
      </defs>
      <g
        mask={outdoors ? undefined : "url(#snow-glass)"}
        filter={tint.amount > 0 ? "url(#snow-tint)" : undefined}
        fill="#FFFFFF"
        style={outdoors ? { "--y0": "-10px", "--y1": "290px" } : undefined}
      >
        {flakes.map((f, i) => {
          const layer = LAYERS[f.layer];
          return (
            <g
              key={i}
              className="snow-fall"
              opacity={layer.opacity}
              style={{
                "--x0": f.x0,
                "--drift": f.drift,
                animationDuration: `${f.dur}s`,
                animationDelay: `${f.delay}s`,
              }}
            >
              <g
                className="snow-sway"
                style={{
                  "--sway": f.sway,
                  animationDuration: `${f.swayDur}s`,
                  animationDelay: `${f.delay}s`,
                }}
              >
                <Shape name={layer.shape} px={layer.px} />
              </g>
            </g>
          );
        })}
      </g>
    </>
  );
}
