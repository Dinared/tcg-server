import type { Mesh, WebGLRenderer } from 'three'

/** Your hand has the nearest bit of the depth range to itself: nothing on the table can cover it, and its cards still cover each other. */
export function onTop(m: Mesh, on: boolean) { m.onBeforeRender = on ? nearest : nothing; m.onAfterRender = on ? whole : nothing }
const range = (far: number) => (gl: WebGLRenderer) => { gl.getContext().depthRange(0, far) }, nearest = range(0.01), whole = range(1), nothing = () => {}
