import { isReaction } from '../../party/emoji';
import { REACTIONS } from '../../party/protocol';

// The reaction buttons of the person on this device. Everyone else sees whatever they send.

const KEY = 'vigfin.reactions';

export function myReactions(): string[] {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(l) && l.length === REACTIONS.length && l.every(isReaction)) return l;
  } catch {
    /* start with the usual ones */
  }
  return [...REACTIONS];
}
export function saveReactions(l: string[]) {
  try {
    if (l.join() === REACTIONS.join()) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    /* private mode: they last until the page closes */
  }
}
/** Puts `e` at place `i`. If it already has a button, the two swap, so nothing is there twice. */
export function place(l: string[], i: number, e: string) {
  const from = l.indexOf(e);
  return l.map((x, n) => (n === i ? e : n === from ? l[i] : x));
}

export const CHOICES = [
  ...'😂 🤣 😭 😍 🥰 😘 😎 🤓 🤩 🥳 😏 😅 😬 🙄 😴 🥱 🤔 🤨 😳 🫣 🫠 😱 😨 🤯 😡 🤬 😈 💀 👻 🤡 🤮 🤢 😢 🥺 😇 🤗 🤭 🤫 🫡 😐'.split(' '),
  ...'👏 👍 👎 🙌 🙏 💪 👀 🫶 🤝 ✌️ 🤞 🤌 👌 🤘 👋 🤦 🤷 💅 🧠 👑'.split(' '),
  ...'❤️ 🧡 💛 💚 💙 💜 🖤 💔 💯 🔥 ✨ 💥 ⭐ 🎉 🎊 🏆 💩 💣 💤 ❓ ❗ ✅ ❌ 🚩'.split(' '),
  ...'🍿 🍕 🍔 🍟 🌮 🍩 🍪 🍫 🍺 🍷 🍸 🥤 ☕ 🧀 🥑 🌶️'.split(' '),
  ...'🐶 🐱 🐸 🐵 🐔 🦄 🐍 🦖 🐐 🐟 🚗 🚀 ⚽ 🏀 🏈 🎮 🎬 🎵 🎸 💰 🎯 🕹️ 🎃 🎄'.split(' '),
];
