// GymOn on a Zepp OS wrist: the app's dark look and orange brand accent (frontend/src/index.css;
// the watch does not get the phone's personal accent), plus the GymOn mark, for small AMOLED screens.
//
//   - Black is true black, not a tinted near-black: on AMOLED an off pixel costs no battery and
//     makes the bezel disappear (frontend-design: tinted near-black is a default, not a choice).
//   - One thing in orange per screen, the thing to press (frontend-design: spend boldness in one place;
//     design-taste-frontend: one accent, flat colour, no gradients, no glows, no shadows at rest).
//   - Numbers huge and bold, labels small and quiet, two sizes doing the work
//     (design-taste-frontend: "one very large, one small"; apple-design: hierarchy from weight + size).
//   - Quiet text #A1A1A6 is 8:1 on black, never below 4.5:1 (ui-ux-pro-max color-contrast).
//   - Tap targets 48 px or more on a 480 px screen, 8 px apart (ui-ux-pro-max touch-target-size,
//     touch-spacing), and everything kept inside the round safe area (safe-area-awareness).
export const C = {
  bg: 0x000000,
  // GymOn orange and its pressed shade; near-black is 7.5:1 on the swatch.
  accent: 0xff7a1a,
  accentPress: 0xbf5c14,
  onAccent: 0x080b10,
  tile: 0x1c1c1e,
  tileHi: 0x2c2c2e,
  text: 0xffffff,
  quiet: 0xa1a1a6,
  warm: 0xff9f0a,
  red: 0xff453a,
  track: 0x2b1b11,
  // The brand mark and the "On" in the watch's compact GymOn lockup; same orange as the UI accent.
  brand: 0xff7a1a,
  brandInk: 0xeef1f6,
}

// Type sizes in design pixels (480 wide): a number, a title, a label. Nothing in between.
export const T = { hero: 112, number: 72, title: 34, body: 28, label: 24 }

// The smallest a target may be (design pixels).
export const TAP = 56
