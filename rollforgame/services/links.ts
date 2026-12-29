/** Links the app opens, kept in one place. */

/**
 * The hosted privacy policy, opened from Settings › About.
 *
 * TODO(release blocker): set this to the real hosted policy (an https URL)
 * before App Store release. While it is null, Settings shows
 * "Privacy policy (coming soon)" (not tappable) and `npm run check-release`
 * fails. There is no placeholder URL on purpose, so a dead link can't ship.
 */
export const PRIVACY_POLICY_URL: string | null = null;
