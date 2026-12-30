import type { Options } from './options.ts'

/** Count only intervals following a rendered frame. Idle tables and suspended tabs cost no samples. */
export class Resolution {
  ratio = 1
  private ceiling = 1
  private floor = 1
  private elapsed = 0
  private frames = 0
  private fast = 0

  configure(quality: Options['quality'], density: number) {
    this.floor = Math.min(density, 1) * 0.75
    this.ceiling = quality === 'low' ? this.floor : Math.min(density, quality === 'medium' ? 1 : 2)
    this.ratio = this.ceiling
    this.elapsed = this.frames = this.fast = 0
  }

  /** Drop a step below 45 fps. Require several good seconds before trying a sharper picture again. */
  sample(ms: number) {
    if (ms <= 0 || ms > 250 || this.floor === this.ceiling) return
    this.elapsed += ms
    this.frames++
    if (this.elapsed < 1500) return
    const fps = this.frames * 1000 / this.elapsed
    this.elapsed = this.frames = 0
    this.fast = fps >= 58 ? this.fast + 1 : 0
    if (fps < 45) this.ratio = Math.max(this.floor, this.ratio - 0.25)
    else if (this.fast >= 4) {
      this.ratio = Math.min(this.ceiling, this.ratio + 0.25)
      this.fast = 0
    }
  }
}

export function rendererName(context: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = context.getExtension('WEBGL_debug_renderer_info')
  return (info && context.getParameter(info.UNMASKED_RENDERER_WEBGL)) || 'Renderer unavailable'
}
