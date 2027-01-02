export type Point = { x: number; y: number };
export type Area = Point & { width: number; height: number };
type Component = {
  name: string;
  aliases: string[];
  status: "area" | "shared" | "provisional" | "unmarked";
  area?: Area;
};
export type View = {
  key: string;
  title: string;
  features: (Point & { name: string })[];
  reviewAreas?: (Area & { name: string })[];
  componentMap?: { machines: string[]; components: Component[] };
};
export const cleanName = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[-\s]+/g, " ");
const same = (a: string, b: string) => cleanName(a) === cleanName(b);
export const describe = {
  area: "Illustrative area",
  shared: "Shared area",
  provisional: "Provisional area",
  unmarked: "Location unconfirmed",
};

export function componentFor(view: View | undefined, name: string) {
  return view?.componentMap?.components.find((c) =>
    [c.name, ...c.aliases].some((label) => same(label, name)),
  );
}

// A drawing is scoped by machine and view, never by the last camera angle
// the operator explored. A declared map takes priority over old feature pins.
export function inspectionMap(views: View[], machine: string) {
  const mapped = views.find((v) => v.componentMap);
  const drawing = mapped?.componentMap?.machines.includes(machine)
    ? mapped
    : undefined;
  const wire = views.find((v) => v.key === "wireframe");
  const component = (name: string) => componentFor(drawing, name);
  const canonical = (name: string) => component(name)?.name ?? name;

  function target(part: string) {
    if (mapped) {
      const entry = component(part);
      return {
        view: drawing ?? wire,
        name: canonical(part),
        point: undefined,
        area: entry?.area,
        status: entry?.status ?? ("unmarked" as const),
      };
    }
    const match = (f: { name: string }) => same(f.name, part);
    const view = wire?.features.some(match)
      ? wire
      : (views.find((v) => v.features.some(match)) ?? wire);
    const hits = view?.features.filter(match) ?? [];
    const area = wire?.reviewAreas?.find(match);
    return {
      view,
      name: part,
      point: hits.length === 1 ? hits[0] : undefined,
      area,
      status: area ? ("area" as const) : ("unmarked" as const),
    };
  }
  return { mapped, drawing, component, canonical, target };
}

// Keep even a small area near an edge in frame. Scale around its centre,
// clamping the translation so that there's never a gap beside the image.
export function areaTransform(area: Area) {
  const scale = Math.min(4, 0.72 / Math.max(area.width, area.height));
  const shift = (center: number) =>
    Math.max(1 - scale, Math.min(0, 0.5 - center * scale)) * 100 + "%";
  if (scale <= 1) return undefined;
  return {
    transformOrigin: "0 0",
    transform:
      "translate(" +
      shift(area.x + area.width / 2) +
      ", " +
      shift(area.y + area.height / 2) +
      ") scale(" +
      scale +
      ")",
  };
}
