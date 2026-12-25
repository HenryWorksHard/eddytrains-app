// Checks for what strangers type into forms anyone can reach (the free guide
// sign-up, the trainer sign-up).

// One @, no spaces, commas or brackets, and a real-looking domain. Resend
// refuses addresses like "sam@gmail.com," and one bad address would hold up
// everyone in the same group send.
const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/

/** Expects the address trimmed and in lower case. */
export const isEmailAddress = (email: string) =>
  email.length <= 254 && EMAIL.test(email) && !email.includes('..') && !email.startsWith('.') && !email.includes('.@')

/**
 * True when a name carries a link or an email address. Our emails greet people
 * by name and make links clickable, so without this a stranger could enter
 * someone else's email with a link as the name and have CMPD send it.
 */
export const nameHasLink = (name: string) => /:\/\/|www\.|@|\/\/|[a-z0-9-]\.[a-z]{2,}\//i.test(name)

/** "evil.com" becomes "evil. com", so a mail app does not turn it into a link itself. */
export const unlinkName = (name: string) => name.replace(/\.(?=\p{L}{2})/gu, '. ')
