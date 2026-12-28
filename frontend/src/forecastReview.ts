import { fmt } from "./presentation";
import { number } from "./metrics";

export type Backtest = { horizon: number; samples: number; linear_mae_pp: unknown; rolling_mae_pp: unknown };
export function forecastReview(last?: Backtest) {
  const linear = number(last?.linear_mae_pp),
    rolling = number(last?.rolling_mae_pp);
  if (
    !last ||
    !Number.isSafeInteger(last.samples) ||
    last.samples < 10 ||
    linear == null ||
    rolling == null ||
    linear < 0 ||
    rolling < 0
  )
    return "Limited validation. At least ten comparable historical predictions are needed for this horizon.";
  const note =
    linear < rolling
      ? "The linear forecast had lower historical error."
      : linear > rolling
        ? "The seven-day rolling average had lower error. Treat the linear projection cautiously."
        : "Neither method had a historical advantage.";
  return (
    note +
    " Mean absolute error over " +
    fmt(last.samples) +
    " predictions · linear " +
    fmt(linear) +
    " pp vs rolling " +
    fmt(rolling) +
    " pp. Future accuracy is unknown."
  );
}
