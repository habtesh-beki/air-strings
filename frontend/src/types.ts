export interface Vec { x: number; y: number }
export type Side = 'left' | 'right'
export const SIDES: Side[] = ['left', 'right']

/** One hand as sent by the Python backend (normalised 0..1 coordinates). */
export interface HandPacket {
  landmarks: [number, number][]
  pinching: boolean
  ratio: number
  stale: boolean
}
export interface FramePacket {
  t: number
  width: number
  height: number
  inferenceMs: number
  hands: Partial<Record<Side, HandPacket>>
}

/** One hand in stage pixels. */
export interface Hand { points: Vec[]; pinching: boolean; ratio: number; stale: boolean }
export type Hands = Partial<Record<Side, Hand>>

export const LM = { wrist: 0, thumbTip: 4, indexTip: 8, middleTip: 12, ringTip: 16, pinkyTip: 20 }
export const PLUCK_FINGERS = [LM.indexTip, LM.middleTip, LM.ringTip, LM.pinkyTip]
