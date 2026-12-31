// pose.js: where all of a scene is at a moment of one of its clips, or at rest: what the keys say, and then what bones do
// by themselves. Whoever draws, measures or writes a movement asks here.
import { solved } from '../rig/solve.js'
import { placeIn, poseAt } from './clip.js'

// poseOf is the pose at some seconds into a clip, by its name or as it is; without one it is that at rest. It is null
// where all stands as the scene says.
export function poseOf(scene, clip, seconds = 0) {
  const moves = typeof clip === 'string' ? scene.clips[clip] : clip
  return solved(scene, moves ? poseAt(moves, placeIn(moves, seconds)) : null, moves, seconds)
}
