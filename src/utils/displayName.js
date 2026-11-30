// Display-name helpers. The login username must never be shown as the user's name.

const clean = (v) => (typeof v === 'string' ? v.trim() : '');
const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

// True when `name` is a usable display name (non-empty and not the login username).
export const isRealName = (name, username) =>
  clean(name) !== '' && !same(name, username);

// Name to show in the UI, or null when only the username is known.
export const getDisplayName = (employee, currentUser) => {
  const username = currentUser?.username;
  if (isRealName(employee?.name, username)) return clean(employee.name);
  if (isRealName(currentUser?.fullName, username)) return clean(currentUser.fullName);
  return null;
};

export const getInitials = (name) =>
  name
    ? name.split(/\s+/).filter(Boolean).map((n) => n[0]).join('').substring(0, 2).toUpperCase()
    : '';

// Decide which name wins at load time.
// Returns { name, pushToCloud }: `name` is what to use ('' when none known),
// `pushToCloud` is true when the local name should be written to Supabase.
export const resolveDisplayName = ({ cloudName, localName, username, localPending = false }) => {
  const cloudReal = isRealName(cloudName, username);
  const localReal = isRealName(localName, username);
  if (localReal && localPending) return { name: clean(localName), pushToCloud: true };
  if (cloudReal) return { name: clean(cloudName), pushToCloud: false };
  if (localReal) return { name: clean(localName), pushToCloud: true };
  return { name: '', pushToCloud: false };
};
