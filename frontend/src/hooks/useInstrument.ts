import { useState, useSyncExternalStore } from 'react'
import { Instrument } from '../Instrument'

export function useInstrument() {
  const [instrument] = useState(() => new Instrument())
  const snapshot = useSyncExternalStore(instrument.subscribe, instrument.getSnapshot)
  return { instrument, snapshot }
}
