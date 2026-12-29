import { MeshLambertMaterial, RepeatWrapping, type Texture } from 'three'
import { COLORS } from './models.ts'

/** The wood of the table and the chairs, for geometry that is `textured`. Plain brown until its picture is here. */
export const wood = new MeshLambertMaterial({ color: COLORS.wood, vertexColors: true })
export function setGrain(t: Texture) { t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true; wood.map = t; wood.color.set('#fff'); wood.needsUpdate = true }
