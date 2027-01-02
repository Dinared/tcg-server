/** Fetches a picture, waiting while the server is still getting it. `wanted` stops the wait when nobody needs it any more. */
export async function fetchPicture(url: string, wanted: () => boolean = () => true): Promise<Response> {
  for (;;) {
    const r = await fetch(url)
    if (r.status !== 202) return r
    await new Promise(ok => setTimeout(ok, 1200 + Math.random() * 600))
    if (!wanted()) throw new Error('no longer needed')
  }
}

export async function loadPicture(url: string, options?: ImageBitmapOptions, wanted?: () => boolean, most = 0): Promise<ImageBitmap> {
  const r = await fetchPicture(url, wanted)
  if (!r.ok) throw new Error(`${r.status} for a picture`)
  const pic = await createImageBitmap(await r.blob(), options); if (!most || pic.width <= most) return pic
  const small = await createImageBitmap(pic, { resizeWidth: most, resizeHeight: Math.round(pic.height * most / pic.width), resizeQuality: 'high' }); pic.close(); return small
}
