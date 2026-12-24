/**
 * Kori's motion, used by <Kori> in packages/ui. Both apps' Tailwind configs
 * spread these in, so the animate-kori-* classes exist in each.
 *
 * Keyframes move Kori with the individual translate/rotate/scale properties,
 * not `transform`: they add to a tilt or offset a placement already sets
 * instead of replacing it. Distances are percentages of Kori's own size, so
 * a 72px Kori moves as gently as a 200px one. Kori turns these on only under
 * motion-safe, so a phone set to reduce motion shows a still Kori.
 */
export const koriKeyframes = {
  // Hello and festive: hovering in place.
  "kori-float": {
    "0%, 100%": { translate: "0 0", rotate: "0deg" },
    "50%": { translate: "0 -4%", rotate: "-2deg" },
  },
  // Sending: flying ahead, dipping with the air.
  "kori-fly": {
    "0%, 100%": { translate: "0 0", rotate: "0deg" },
    "25%": { translate: "3% -6%", rotate: "-5deg" },
    "50%": { translate: "6% 0", rotate: "0deg" },
    "75%": { translate: "3% 5%", rotate: "4deg" },
  },
  // Sleeping: slow breaths.
  "kori-breathe": {
    "0%, 100%": { scale: "1 1" },
    "50%": { scale: "1.025 0.975" },
  },
  // Thinking: rocking while it works something out.
  "kori-ponder": {
    "0%, 100%": { rotate: "-3deg" },
    "50%": { rotate: "3deg" },
  },
  // Parked offline: idling on the runway. Stretches up from the bottom so
  // the runway line stays put.
  "kori-idle": {
    "0%, 100%": { scale: "1 1" },
    "50%": { scale: "1 1.035" },
  },
  // Celebrate: one hop and a wiggle, then still.
  "kori-cheer": {
    "0%": { translate: "0 0", rotate: "0deg" },
    "30%": { translate: "0 -12%", rotate: "-10deg" },
    "55%": { translate: "0 0", rotate: "5deg" },
    "75%": { rotate: "-2deg" },
    "100%": { translate: "0 0", rotate: "0deg" },
  },
  // Oops: one shake.
  "kori-wobble": {
    "0%, 100%": { rotate: "0deg" },
    "20%": { rotate: "-7deg" },
    "40%": { rotate: "6deg" },
    "60%": { rotate: "-4deg" },
    "80%": { rotate: "2deg" },
  },
};

export const koriAnimation = {
  "kori-float": "kori-float 4s ease-in-out infinite",
  "kori-fly": "kori-fly 1.8s ease-in-out infinite",
  "kori-breathe": "kori-breathe 5s ease-in-out infinite",
  "kori-ponder": "kori-ponder 3.4s ease-in-out infinite",
  "kori-idle": "kori-idle 3.5s ease-in-out infinite",
  // Waits for a parent's entrance (KoriDone springs Kori in first).
  "kori-cheer": "kori-cheer 0.9s ease-out 0.35s both",
  "kori-wobble": "kori-wobble 0.7s ease-in-out 0.2s both",
};
