/**
 * A typed mark the server would reject (D11): not a number, below 0, above
 * the subject's maximum, or more than 2 decimals. Blank means "not entered"
 * and is not an error.
 */
export function isInvalidMark(value: string, maxMarks: number): boolean {
  if (value.trim() === "") return false;
  const n = Number(value);
  return (
    !Number.isFinite(n) ||
    n < 0 ||
    n > maxMarks ||
    Math.round(n * 100) !== n * 100
  );
}
