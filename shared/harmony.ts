/** MIDI pitch, absolute onset and end in beats, then release in seconds. */
export interface HeldNote { note: number; at: number; end: number; release: number }
export interface HarmonyBar {
  chord: number[] // pitch classes
  safe: boolean // can enter on this downbeat without missing a held voice
  idle: HeldNote[]
  combat: HeldNote[]
}
