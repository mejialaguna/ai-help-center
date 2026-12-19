/** Two letters for the avatar. An account with no username shows its role. */
export function initials(username: string | null, isAdmin: boolean): string {
  const letters = (username ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 2);
  return (letters || (isAdmin ? 'A' : 'U')).toUpperCase();
}
