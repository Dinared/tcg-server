import type { VoiceServer } from '../shared/messages.ts'

/**
 * Servers that help browsers find each other for voice, as in `stun:host:port turn:name:password@host:port`.
 * STUN only tells a browser its own address. TURN passes the sound on when two browsers cannot reach each other.
 */
export function voiceServers(text: string): VoiceServer[] {
  return text.split(/\s+/).filter(Boolean).map(s => {
    const m = /^(stuns?|turns?):(?:([^:@]+):([^@]+)@)?([^@\s]+)$/.exec(s)
    if (!m || m[1].startsWith('turn') !== !!m[2]) throw new Error('VOICE_SERVERS must look like stun:host:port or turn:name:password@host:port')
    return { urls: `${m[1]}:${m[4]}`, ...(m[2] ? { username: m[2], credential: m[3] } : {}) }
  })
}
