import { useState } from "react";

// Local geometry only. Station order is shared with the schematic and readings.
type Vec = [number, number, number];
type Solid = { station: number; center: Vec; size: Vec };
export type Layout = { revision: string; solids: Solid[]; anchors: Vec[] };
export const example: Layout = {
  revision: "Illustrative model 01",
  anchors: [
    [-195, 0, 124],
    [-65, 0, 124],
    [65, 0, 124],
    [195, 0, 124],
  ],
  solids: [],
};
function part(station: number, center: Vec, size: Vec) {
  example.solids.push({ station, center, size });
}
part(-1, [0, 0, 17], [528, 118, 15]);
for (const x of [-220, 220]) for (const y of [-41, 41]) part(-1, [x, y, 0], [24, 18, 29]);
for (const x of [-195, -65, 65, 195]) {
  const n = (x + 195) / 130;
  part(n, [x, 0, 36], [120, 100, 23]);
  for (const y of [-39, 39]) part(n, [x, y, 53], [115, 8, 10]);
}
for (const k of [-1, 1]) {
  part(0, [-214, k * 26, 76], [66, 21, 51]);
  part(0, [-163, k * 17, 68], [35, 19, 34]);
  part(1, [-65, k * 20, 69], [102, 22, 30]);
  part(1, [-65, k * 20, 87], [84, 20, 6]);
  part(2, [65, k * 37, 76], [22, 15, 64]);
  part(3, [195 + k * 30, 0, 70], [27, 66, 36]);
  part(3, [195 + k * 30, 0, 99], [16, 53, 22]);
}
part(2, [65, 0, 104], [34, 92, 10]);
part(2, [65, 0, 84], [9, 61, 24]);
part(3, [195, 0, 65], [16, 84, 19]);
const faces = [
  [0, 1, 3, 2],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [0, 2, 6, 4],
  [1, 3, 7, 5],
];
export function LayoutView({
  stations,
  selected,
  choose,
  model = example,
}: {
  stations: string[];
  selected: number;
  choose: (i: number) => void;
  model?: Layout;
}) {
  const [angle, set] = useState(24);
  const yaw = (angle * Math.PI) / 180;
  const project = ([x, y, z]: Vec) => {
    const u = x * Math.cos(yaw) - y * Math.sin(yaw),
      v = x * Math.sin(yaw) + y * Math.cos(yaw);
    return { x: 330 + u, y: 226 + 0.48 * v - 0.877 * z, depth: 0.877 * v + 0.48 * z };
  };
  const panels = model.solids
    .flatMap(({ center, size, station }, i) => {
      const vertices = Array.from({ length: 8 }, (_, j) =>
        project(center.map((x, k) => x + size[k] * (((j >> k) & 1) - 0.5)) as Vec),
      );
      return faces.map((ids, f) => {
        const points = ids.map((k) => vertices[k]);
        const palette =
          station === selected
            ? ["#167e7c", "#8af4de", "#1d868d", "#23ada4", "#2c9f9b", "#43c3ad"]
            : station < 0
              ? ["#172537", "#4e6579", "#253b53", "#314961", "#25374b", "#304455"]
              : ["#38536a", "#a6bdcd", "#385470", "#476681", "#57778f", "#6992aa"];
        return {
          depth: points.reduce((v, p) => v + p.depth, 0),
          el: (
            <polygon
              key={i + "-" + f}
              stroke="#0c2031"
              strokeWidth=".95"
              points={points.map((p) => p.x + "," + p.y).join(" ")}
              fill={palette[f]}
              onClick={() => {
                if (station >= 0) choose(station);
              }}
            />
          ),
        };
      });
    })
    .sort((a, b) => a.depth - b.depth);
  return (
    <section className="layout123" aria-label="Illustrative equipment layout">
      <p>{model.revision} · Training geometry only · Site layout pending</p>
      <svg
        viewBox="0 0 660 370"
        role="img"
        aria-label={"Rotated equipment view. Selected " + stations[selected]}
      >
        {panels.map((p) => p.el)}
        {model.anchors.map((point, i) => {
          const p = project(point);
          return (
            <g key={i} transform={`translate(${p.x} ${p.y - 20})`} onClick={() => choose(i)}>
              <path d="M0 0v20" stroke="#86f1dd" />
              <circle r="17" fill={selected === i ? "#7de9d1" : "#132c45"} stroke="#97d4e1" />
              <text textAnchor="middle" y="6" fill={selected === i ? "#0b192f" : "white"} fontSize="18">
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>
      <label>
        Rotate layout{" "}
        <input type="range" min="-52" max="52" value={angle} onChange={(e) => set(Number(e.target.value))} />
      </label>
      <button type="button" onClick={() => set(24)}>
        Reset view
      </button>
      <div>
        {stations.map((s, i) => (
          <button type="button" key={s} aria-pressed={selected === i} onClick={() => choose(i)}>
            {i + 1} · {s}
          </button>
        ))}
      </div>
    </section>
  );
}
