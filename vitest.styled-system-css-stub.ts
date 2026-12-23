export const css = (..._args: unknown[]): string => ""; // eslint-disable-line @typescript-eslint/no-unused-vars
export const cx = (...classes: unknown[]): string =>
  classes.filter((name) => typeof name === "string" && name !== "").join(" ");
