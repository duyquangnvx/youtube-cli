const PLAIN_WORD = /^[\w@%+=:,./-]+$/;

const quoted = (word: string): string =>
  PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;

export const shellLine = (words: readonly string[]): string => words.map(quoted).join(" ");
