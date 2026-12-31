// Kept apart from protocol.ts: the TV app loads that one, and old TVs can't read this expression.

const ONE = '\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?';
const EMOJI = new RegExp(`^(?:\\p{Regional_Indicator}{2}|[0-9#*]\\uFE0F?\\u20E3|${ONE}[\\u{E0020}-\\u{E007F}]*(?:\\u200D${ONE})*)$`, 'u');

/** Exactly one emoji: also a flag, a skin tone or a family, which are several characters. Never text. */
export const isReaction = (e: unknown): e is string => typeof e === 'string' && e.length <= 40 && EMOJI.test(e);
