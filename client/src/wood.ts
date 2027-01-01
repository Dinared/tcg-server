import { MeshLambertMaterial, RepeatWrapping, type Texture } from 'three'
import { lacquer } from './porcelain.ts'

/** The dark stain that goes over the picture of the wood. */
const STAIN = '#666666'

/** The wood of the table and the chairs, for geometry that is `textured`. Dark and lacquered, and plain until its picture is here. */
export const wood = lacquer(new MeshLambertMaterial({ color: '#3a2015', vertexColors: true }))
export function setGrain(t: Texture) { t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true; wood.map = t; wood.color.set(STAIN); wood.needsUpdate = true }
