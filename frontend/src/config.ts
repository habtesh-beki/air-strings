/** Every tunable number for the instrument. Units: stage pixels and milliseconds. */
export const STAGE = { width: 1080, height: 1920 }

export const CONFIG = {
  maxStrings: 12,
  // creation
  minLength: 180,        // shorter pinch-pairs are treated as accidents
  maxLength: 1300,       // length mapped to the lowest note
  minHoldMs: 250,        // both pinches must be held at least this long
  releaseLookbackMs: 200, // fingers drift while opening: use anchors from just before
  lostGraceMs: 600,      // wait this long for a vanished hand, then cancel
  duplicateRadius: 70,   // both ends this close to an existing string = duplicate
  // editing
  grabRadius: 55,        // pinch this close to a string selects it
  endpointRadius: 110,   // second hand must be this close to an end to stretch
  trash: { x: 540, y: 1450, radius: 120, holdMs: 700 },
  // plucking
  deadband: 7,           // finger must clear the line by this much to arm or fire
  pluckCooldownMs: 90,   // per finger per string
  maxJump: 700,          // larger per-frame jumps are tracking glitches
  newStringMuteMs: 350,
  handMuteMs: 300,       // after releasing a pinch, fingers opening must not pluck
}
export type Config = typeof CONFIG
