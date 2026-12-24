/** First letters to pick from in a big library. "#" is everything before A: numbers and symbols. */
export const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
export const letterQuery = (l?: string | null): Record<string, string> => (!l ? {} : l === '#' ? { nameLessThan: 'A' } : { nameStartsWith: l });
