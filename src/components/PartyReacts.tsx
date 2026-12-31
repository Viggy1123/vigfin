import { useState } from 'react';
import { REACTIONS } from '../../party/protocol';
import { isReaction } from '../../party/emoji';
import { send } from '../lib/party';
import { CHOICES, myReactions, place, saveReactions } from '../lib/reactions';

/** The row of reaction buttons, and choosing which ones are in it. */
export function PartyReacts() {
  const [mine, setMine] = useState(myReactions);
  const [slot, setSlot] = useState<number | null>(null);
  const [own, setOwn] = useState('');
  const change = (l: string[]) => {
    setMine(l);
    saveReactions(l);
  };
  if (slot === null)
    return (
      <div className="pp__reacts">
        {mine.map((r) => (
          <button key={r} onClick={() => send({ t: 'react', e: r })} aria-label={`React ${r}`}>
            {r}
          </button>
        ))}
        <button className="pp__edit" onClick={() => setSlot(0)} aria-label="Change the reactions" title="Change the reactions">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19 4 20z" />
          </svg>
        </button>
      </div>
    );
  const pick = (e: string) => {
    change(place(mine, slot, e));
    setSlot((slot + 1) % mine.length);
  };
  const typed = own.trim();
  return (
    <div className="pp__pick" role="group" aria-label="Change the reactions">
      <p>Tap the one to replace, then its new emoji.</p>
      <div className="pp__slots">
        {mine.map((r, i) => (
          <button key={r} className={i === slot ? 'on' : ''} aria-pressed={i === slot} onClick={() => setSlot(i)} aria-label={`Replace ${r}`}>
            {r}
          </button>
        ))}
      </div>
      <div className="pp__grid">
        {CHOICES.map((e) => (
          <button key={e} onClick={() => pick(e)} aria-label={`Use ${e}`}>
            {e}
          </button>
        ))}
      </div>
      <form
        className="pp__own"
        onSubmit={(e) => {
          e.preventDefault();
          if (!isReaction(typed)) return;
          pick(typed);
          setOwn('');
        }}
      >
        <input
          value={own}
          onChange={(e) => setOwn(e.target.value)}
          onKeyDown={(e) => e.nativeEvent.stopPropagation() /* not a shortcut for the player */}
          placeholder="Or type any emoji"
          aria-label="Any other emoji"
          autoComplete="off"
        />
        {typed ? (
          <button className="btn btn--grad" disabled={!isReaction(typed)}>
            Use
          </button>
        ) : (
          <>
            {mine.join() !== REACTIONS.join() && (
              <button type="button" className="pm__link" onClick={() => change([...REACTIONS])}>
                Reset
              </button>
            )}
            <button type="button" className="btn btn--grad" onClick={() => setSlot(null)}>
              Done
            </button>
          </>
        )}
      </form>
    </div>
  );
}
