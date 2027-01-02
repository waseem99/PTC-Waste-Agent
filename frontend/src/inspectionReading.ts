// A speech transcript may spell out the unit printed on the card. Only
// recognize equivalent names. Never convert readings or equate running
// time to clock time.
function unitKey(value: string) {
  const unit = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (/^(?:running (?:hours?|hrs?|h))$/.test(unit)) return "running h";
  if (/^(?:hours?|hrs?)$/.test(unit)) return "h";
  if (/^(?:minutes?|mins?)$/.test(unit)) return "min";
  if (/^millimet(?:er|re)s?$/.test(unit)) return "mm";
  if (/^(?:° ?c|degrees? celsius|celsius|c)$/.test(unit)) return "°c";
  if (/^per ?cent$/.test(unit)) return "%";
  if (unit === "bars") return "bar";
  return unit;
}

export function readObservation(
  text: string,
  expectedUnit: string,
  side: string,
) {
  const entry = text
    .toLowerCase()
    .trim()
    .match(
      /^(?:(?:my|the|current|new) )?(?:(inner|outer) )?(?:(?:reading|pressure|it) )?(?:is )?(\d{1,7}(?:\.\d{1,6})?)\s*([a-z°%·/ ]*)[.?]?$/,
    );
  if (!entry) return;
  if (entry[1] && entry[1] !== side) return { error: "side" } as const;
  const unit = unitKey(entry[3]);
  if (unit && unit !== unitKey(expectedUnit)) return { error: "unit" } as const;
  return { value: entry[2] } as const;
}
