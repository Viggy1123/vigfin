/** Color that always goes with the same person. */
export const personColor = (user: string) => {
  let h = 0;
  for (let i = 0; i < user.length; i++) h = (h * 31 + user.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360}, 62%, 48%)`;
};

export function Avatar({ user, name, off }: { user: string; name: string; off?: boolean }) {
  return (
    <span className={`pp__av ${off ? 'pp__av--off' : ''}`} style={{ background: personColor(user) }} title={name}>
      {name[0]?.toUpperCase()}
    </span>
  );
}
