import { useEffect, useRef } from 'react'
import { STAGE } from '../config'
import type { Instrument } from '../Instrument'

/** The 1080x1920 canvas: mirrored webcam, strings, hand skeleton and effects. */
export function CameraView({ instrument }: { instrument: Instrument }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    instrument.attach(ref.current!)
    return () => instrument.detach()
  }, [instrument])
  return (
    <canvas
      ref={ref}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        instrument.selectAt({
          x: ((e.clientX - r.left) / r.width) * STAGE.width,
          y: ((e.clientY - r.top) / r.height) * STAGE.height,
        })
      }}
    />
  )
}
