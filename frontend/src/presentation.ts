export type WindowRange = { start: string; end: string };
export const fmt = (n: number | string | null | undefined, percent = false) =>
  n == null ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }) + (percent ? "%" : "");
export const date = (s: string | null | undefined) =>
  s ? new Date(s).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—";
export const query = (id: string, range: WindowRange) =>
  new URLSearchParams({ equipment_id: id, ...range }).toString();
