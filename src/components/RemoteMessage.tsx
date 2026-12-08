import { dismissMessage, useRemoteMessage } from '../lib/remote';

/** Message sent from the Jellyfin dashboard ("Send message"). Shows over everything, player included. */
export function RemoteMessage() {
  const m = useRemoteMessage();
  if (!m) return null;
  return (
    <div key={m.id} className="rmsg" role="alert" onClick={dismissMessage}>
      {m.header && <div className="rmsg__head">{m.header}</div>}
      <div className="rmsg__text">{m.text}</div>
    </div>
  );
}
