// CMPD Fitness on the App Store, in one place, so the emails, the invite
// screen and the menu can never point at different listings. The same id is
// in the root layout's `itunes` metadata (Safari's Smart App Banner).

export const APP_STORE_ID = '6839503828'

export const APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}`

// Apple's own link to the write-a-review screen. It only works for an Apple ID
// that has downloaded the app ("You must own this item to write a Customer
// Review" otherwise), so it is only offered inside the iPhone app.
export const APP_STORE_REVIEW_URL = `${APP_STORE_URL}?action=write-review`
