const RUN = "Run: ";

export const argvOf = (line: string): readonly string[] =>
  (line.match(/'[^']*'|\S+/g) ?? [])
    .slice(1)
    .map((word) => (word.startsWith("'") ? word.slice(1, -1) : word));

export const runLineOf = (hint: string | undefined): string => {
  const at = hint?.indexOf(RUN) ?? -1;
  if (hint === undefined || at === -1) {
    throw new Error(`Expected a hint holding "${RUN}<command line>", got: ${hint}`);
  }
  return hint.slice(at + RUN.length);
};
