import { useEffect, useState } from 'react'

// Google's <model-viewer>, loaded only when a 3D result is shown. Its Draco/Basis decoders are served
// from /decoders (copied from three.js) instead of Google's CDN, so the strict CSP holds.
let ready
const load = () =>
  (ready ??= import('@google/model-viewer').then(({ ModelViewerElement }) => {
    ModelViewerElement.dracoDecoderLocation = '/decoders/draco/'
    ModelViewerElement.ktx2TranscoderLocation = '/decoders/basis/'
  }))

export default function Model3D({ src, alt }) {
  const [ok, setOk] = useState(false)
  useEffect(() => {
    load().then(() => setOk(true))
  }, [])
  if (!ok) return <div className="media-3d-loading">Loading 3D viewer…</div>
  return <model-viewer class="media-3d" src={src} alt={alt} camera-controls="" auto-rotate="" shadow-intensity="0.6" touch-action="pan-y" />
}
