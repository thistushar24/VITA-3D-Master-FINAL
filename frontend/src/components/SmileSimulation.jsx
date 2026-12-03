import React, { useEffect, useMemo, useRef, useState } from 'react'
import { drawMeshes } from '../draw.js'
import { basePoseForB, composePose, pinhole, relativeLowerPoseForB } from '../geom.js'
import { VITA_SHADES, hexToRgb } from '../shades.js'

const shadeRgb = (shade, fallback = '#F5F2EA') => {
  const hex = VITA_SHADES.find((s) => s.id === shade)?.hex || (shade?.startsWith('#') ? shade : fallback)
  return hexToRgb(hex)
}

const toImgCoords = (e, canvas, w, h) => {
  const r = canvas.getBoundingClientRect()
  return [
    Math.max(0, Math.min(w, ((e.clientX - r.left) * w) / r.width)),
    Math.max(0, Math.min(h, ((e.clientY - r.top) * h) / r.height))
  ]
}

export default function SmileSimulation({
  photoB,
  mesh,
  Vedit,
  alignmentA,
  meshLower,
  VeditLower,
  alignmentALower,
  crop,
  onChangeCrop,
  isCropping,
  setIsCropping,
  fovB,
  onChangeFovB,
  deltaB,
  onChangeDeltaB,
  deltaLowerB,
  onChangeDeltaLowerB,
  opacityB,
  onChangeOpacityB,
  layerOrder,
  onChangeLayerOrder,
  maskPolygons,
  onChangeMaskPolygons,
  onSavePlacement,
  onProceedToCompare,
  isBusy,
  globalShade = 'BL2',
  onChangeGlobalShade,
  globalShadeLower = 'BL2',
  onChangeGlobalShadeLower,
  toothShades = {},
  onChangeToothShades
}) {
  const cropCanvasRef = useRef(null)
  const simCanvasRef = useRef(null)
  const dragCropStart = useRef(null)
  const [imgBObj, setImgBObj] = useState(null)
  const [drawMaskMode, setDrawMaskMode] = useState(false)
  const [draftMask, setDraftMask] = useState([])
  const [viewMode, setViewMode] = useState('fit') // 'fit' (Enlarged) | 'full' (Full Photo B) | 'actual' (1:1)

  const hasUpper = Boolean(mesh && Vedit && alignmentA)
  const hasLower = Boolean(meshLower && VeditLower && alignmentALower)
  const hasBoth = hasUpper && hasLower

  const [activeTarget, setActiveTarget] = useState(hasBoth ? 'both' : hasLower ? 'lower' : 'upper')
  const [showUpper, setShowUpper] = useState(true)
  const [showLower, setShowLower] = useState(true)

  useEffect(() => {
    if (hasBoth) return
    if (hasLower && !hasUpper) setActiveTarget('lower')
    else if (hasUpper && !hasLower) setActiveTarget('upper')
  }, [hasUpper, hasLower, hasBoth])

  // Load Photo B
  useEffect(() => {
    if (!photoB?.url) return
    const img = new Image()
    img.onload = () => setImgBObj(img)
    img.src = photoB.url
  }, [photoB?.url])

  // Camera matrix for Photo B
  const KB = useMemo(() => {
    if (!photoB) return null
    return pinhole(photoB.width, photoB.height, fovB)
  }, [photoB, fovB])

  // Automatic base pose estimates for Photo B from crop region and Photo A alignments
  const baseB = useMemo(() => basePoseForB(mesh, alignmentA, crop, KB), [mesh, alignmentA, crop, KB])
  const baseLowerB = useMemo(
    () => relativeLowerPoseForB(baseB, alignmentA, alignmentALower, meshLower, crop, KB),
    [baseB, alignmentA, alignmentALower, meshLower, crop, KB]
  )

  // Final composed poses for Photo B
  const poseB = useMemo(() => (baseB ? composePose(baseB, deltaB) : null), [baseB, deltaB])
  const poseLowerB = useMemo(() => (baseLowerB ? composePose(baseLowerB, deltaLowerB) : null), [baseLowerB, deltaLowerB])

  // Crop Canvas Rendering
  useEffect(() => {
    if (!isCropping || !imgBObj || !cropCanvasRef.current) return
    const cv = cropCanvasRef.current
    const ctx = cv.getContext('2d')
    const w = photoB.width
    const h = photoB.height

    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(imgBObj, 0, 0, w, h)

    if (crop) {
      // Dim background outside crop
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
      ctx.fillRect(0, 0, w, crop[1])
      ctx.fillRect(0, crop[1] + crop[3], w, h - (crop[1] + crop[3]))
      ctx.fillRect(0, crop[1], crop[0], crop[3])
      ctx.fillRect(crop[0] + crop[2], crop[1], w - (crop[0] + crop[2]), crop[3])

      // Crop bounding rectangle
      ctx.strokeStyle = '#facc15'
      ctx.lineWidth = 3
      ctx.strokeRect(crop[0], crop[1], crop[2], crop[3])

      // Corner handles
      const handleSize = 10
      ctx.fillStyle = '#facc15'
      ;[
        [crop[0], crop[1]],
        [crop[0] + crop[2], crop[1]],
        [crop[0], crop[1] + crop[3]],
        [crop[0] + crop[2], crop[1] + crop[3]]
      ].forEach(([x, y]) => {
        ctx.fillRect(x - handleSize / 2, y - handleSize / 2, handleSize, handleSize)
      })
    }
  }, [isCropping, imgBObj, crop, photoB])

  // Simulation Canvas Rendering
  useEffect(() => {
    if (isCropping || !imgBObj || !simCanvasRef.current || !crop || !KB) return
    if (!poseB && !poseLowerB) return
    const cv = simCanvasRef.current
    const ctx = cv.getContext('2d')
    const isFull = viewMode === 'full'
    const cw = isFull ? photoB.width : crop[2]
    const ch = isFull ? photoB.height : crop[3]

    ctx.clearRect(0, 0, cw, ch)
    ctx.save()
    if (!isFull) {
      ctx.translate(-crop[0], -crop[1])
    }

    // Draw background Photo B
    ctx.drawImage(imgBObj, 0, 0)

    const items = []
    if (hasUpper && showUpper && poseB) {
      items.push({
        mesh,
        V: Vedit,
        pose: poseB,
        K: KB,
        alpha: opacityB,
        color: shadeRgb(globalShade),
        toothColors: toothShades
      })
    }
    if (hasLower && showLower && poseLowerB) {
      items.push({
        mesh: meshLower,
        V: VeditLower,
        pose: poseLowerB,
        K: KB,
        alpha: opacityB,
        color: shadeRgb(globalShadeLower || globalShade),
        toothColors: toothShades
      })
    }

    const renderModel = () => {
      drawMeshes(ctx, items)
    }

    if (layerOrder === 'over') {
      // Model rendered on top, then polygons act as lip occlusions
      renderModel()
      if (maskPolygons.length > 0) {
        maskPolygons.forEach((poly) => {
          if (poly.length < 3) return
          ctx.save()
          ctx.beginPath()
          poly.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])))
          ctx.closePath()
          ctx.clip()
          ctx.drawImage(imgBObj, 0, 0)
          ctx.restore()
        })
      }
    } else {
      // Photo on top; model only visible inside drawn polygons
      if (maskPolygons.length > 0) {
        ctx.save()
        ctx.beginPath()
        maskPolygons.forEach((poly) => {
          if (poly.length < 3) return
          poly.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])))
          ctx.closePath()
        })
        ctx.clip()
        renderModel()
        ctx.restore()
      } else {
        renderModel()
      }
    }

    // Draw draft polygon if user is drawing mask
    if (drawMaskMode && draftMask.length > 0) {
      ctx.strokeStyle = '#facc15'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      draftMask.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])))
      ctx.stroke()
    }

    // Draw existing mask outlines
    if (maskPolygons.length > 0) {
      ctx.strokeStyle = '#06b6d4'
      ctx.lineWidth = 1.5
      ctx.setLineDash([4, 4])
      maskPolygons.forEach((poly) => {
        if (poly.length < 3) return
        ctx.beginPath()
        poly.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])))
        ctx.closePath()
        ctx.stroke()
      })
      ctx.setLineDash([])
    }

    ctx.restore()
  }, [
    isCropping, imgBObj, hasUpper, hasLower, showUpper, showLower,
    mesh, Vedit, poseB, meshLower, VeditLower, poseLowerB,
    crop, KB, opacityB, layerOrder, maskPolygons, drawMaskMode, draftMask,
    viewMode, photoB, globalShade, globalShadeLower, toothShades
  ])

  // Crop interaction handlers
  const handleCropDown = (e) => {
    if (!cropCanvasRef.current) return
    const [x, y] = toImgCoords(e, cropCanvasRef.current, photoB.width, photoB.height)
    dragCropStart.current = [x, y]
    cropCanvasRef.current.setPointerCapture(e.pointerId)
  }

  const handleCropMove = (e) => {
    if (!dragCropStart.current || !cropCanvasRef.current) return
    const [x, y] = toImgCoords(e, cropCanvasRef.current, photoB.width, photoB.height)
    const [x0, y0] = dragCropStart.current
    const nx = Math.round(Math.max(0, Math.min(x, x0)))
    const ny = Math.round(Math.max(0, Math.min(y, y0)))
    const nw = Math.round(Math.min(Math.abs(x - x0), photoB.width - nx))
    const nh = Math.round(Math.min(Math.abs(y - y0), photoB.height - ny))
    onChangeCrop([nx, ny, nw, nh])
  }

  const handleCropUp = () => {
    dragCropStart.current = null
  }

  // Mask drawing interaction handlers
  const handleSimCanvasDown = (e) => {
    if (!drawMaskMode || !simCanvasRef.current || !crop) return
    const isFull = viewMode === 'full'
    const cw = isFull ? photoB.width : crop[2]
    const ch = isFull ? photoB.height : crop[3]
    const [x, y] = toImgCoords(e, simCanvasRef.current, cw, ch)
    const ptX = Math.round(isFull ? x : x + crop[0])
    const ptY = Math.round(isFull ? y : y + crop[1])
    setDraftMask((prev) => [...prev, [ptX, ptY]])
  }

  const handleCloseMask = () => {
    if (draftMask.length < 3) return
    onChangeMaskPolygons([...maskPolygons, draftMask])
    setDraftMask([])
    setDrawMaskMode(false)
  }

  const activeDeltaB = activeTarget === 'lower' ? deltaLowerB : deltaB

  const applyDeltaBChange = (updater) => {
    if (activeTarget === 'upper' || activeTarget === 'both') {
      onChangeDeltaB?.((prev) => updater(prev))
    }
    if (activeTarget === 'lower' || activeTarget === 'both') {
      onChangeDeltaLowerB?.((prev) => updater(prev))
    }
  }

  const updateBTrans = (idx, nextVal) => {
    const diff = nextVal - activeDeltaB.t[idx]
    applyDeltaBChange((d) => {
      const nt = [...d.t]
      nt[idx] = +(nt[idx] + diff).toFixed(2)
      return { ...d, t: nt }
    })
  }

  const updateBRot = (idx, nextVal) => {
    const diff = nextVal - activeDeltaB.rot[idx]
    applyDeltaBChange((d) => {
      const nr = [...d.rot]
      nr[idx] = +(nr[idx] + diff).toFixed(1)
      return { ...d, rot: nr }
    })
  }

  const updateBScale = (nextVal) => {
    const ratio = nextVal / Math.max(activeDeltaB.scale || 1, 1e-4)
    applyDeltaBChange((d) => ({
      ...d,
      scale: +Math.max(0.5, Math.min(1.8, (d.scale || 1) * ratio)).toFixed(3)
    }))
  }

  return (
    <div className="clinical-card">
      <div className="clinical-card-header">
        <div>
          <div className="card-eyebrow">Stage 06 · Smile Composition</div>
          <h2 className="card-title">
            Photo B Smile Simulation &amp; <em>Independent Alignment</em>
          </h2>
          <p className="card-description">
            Photo B is an independent photograph with its own facial geometry, lighting, and camera. Position the edited 3D arch to compose the simulated patient smile.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {!isCropping && (
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => setIsCropping(true)}
              disabled={isBusy}
            >
              Adjust Crop Region
            </button>
          )}
        </div>
      </div>

      {isCropping ? (
        <div>
          <div className="clinical-alert info" style={{ marginBottom: 12 }}>
            <span>ℹ Drag on Photo B below to frame the patient's mouth and smile region.</span>
          </div>
          <div className="viewport-panel">
            <div className="canvas-container">
              <canvas
                ref={cropCanvasRef}
                width={photoB.width}
                height={photoB.height}
                style={{ cursor: 'crosshair' }}
                onPointerDown={handleCropDown}
                onPointerMove={handleCropMove}
                onPointerUp={handleCropUp}
              />
            </div>
            <div style={{ padding: '12px 16px', background: 'var(--bg-card)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {crop ? `Selected Crop: ${crop[2]} × ${crop[3]} px at (${crop[0]}, ${crop[1]})` : 'Draw rectangle to select region'}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => {
                    onChangeCrop([0, 0, photoB.width, photoB.height])
                    setIsCropping(false)
                  }}
                >
                  Use Full Image
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => setIsCropping(false)}
                  disabled={!crop || crop[2] < 30 || crop[3] < 30}
                >
                  Confirm Mouth Crop →
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="workspace-grid">
          {/* Simulation Viewport */}
          <div className="viewport-panel">
            <div className="viewport-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Layer Order:</span>
                <select
                  className="form-select"
                  style={{ width: 'auto', padding: '3px 8px', fontSize: 11 }}
                  value={layerOrder}
                  onChange={(e) => onChangeLayerOrder(e.target.value)}
                >
                  <option value="over">Model on top (polygons hide lips)</option>
                  <option value="under">Photo on top (model shows inside mask)</option>
                </select>
                {hasBoth && (
                  <div style={{ display: 'flex', gap: 8, marginLeft: 4, fontSize: 11 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input type="checkbox" checked={showUpper} onChange={(e) => setShowUpper(e.target.checked)} />
                      Upper
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input type="checkbox" checked={showLower} onChange={(e) => setShowLower(e.target.checked)} />
                      Lower
                    </label>
                  </div>
                )}
              </div>

              <div className="viewport-tools">
                <button
                  type="button"
                  className={`btn btn-sm ${drawMaskMode ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => { setDrawMaskMode(!drawMaskMode); setDraftMask([]) }}
                >
                  {drawMaskMode ? 'Cancel Mask' : 'Draw Lip Occlusion'}
                </button>
                {drawMaskMode && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={handleCloseMask}
                    disabled={draftMask.length < 3}
                  >
                    Close ({draftMask.length} pts)
                  </button>
                )}
                {maskPolygons.length > 0 && !drawMaskMode && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => onChangeMaskPolygons([])}
                  >
                    Clear Masks ({maskPolygons.length})
                  </button>
                )}
              </div>
            </div>

            <div className="canvas-container">
              {crop && (
                <canvas
                  ref={simCanvasRef}
                  width={viewMode === 'full' ? photoB.width : crop[2]}
                  height={viewMode === 'full' ? photoB.height : crop[3]}
                  className={viewMode === 'actual' ? 'actual-fit' : 'scaled-fit'}
                  style={{ cursor: drawMaskMode ? 'crosshair' : 'default' }}
                  onPointerDown={handleSimCanvasDown}
                />
              )}
            </div>

            <div style={{ padding: '8px 14px', background: 'var(--bg-card-subtle)', borderTop: '1px solid var(--border-main)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--text-muted)' }}>
              <span>
                {viewMode === 'full' ? `Full Photo B: ${photoB.width} × ${photoB.height} px` : `Cropped mouth region: ${crop?.[2]} × ${crop?.[3]} px (Enlarged to fit)`}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${viewMode === 'fit' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ padding: '2px 8px', fontSize: 10 }}
                  onClick={() => setViewMode('fit')}
                  title="Enlarge cropped smile to fit workspace"
                >
                  🔍 Fit View
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${viewMode === 'full' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ padding: '2px 8px', fontSize: 10 }}
                  onClick={() => setViewMode('full')}
                  title="Show full patient face with simulated smile"
                >
                  👤 Full Face
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${viewMode === 'actual' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ padding: '2px 8px', fontSize: 10 }}
                  onClick={() => setViewMode('actual')}
                  title="Show 1:1 original crop pixel resolution"
                >
                  1:1
                </button>
              </div>
            </div>
          </div>

          {/* Right Controls Panel */}
          <div className="controls-panel">
            {hasBoth && (
              <div className="control-group">
                <div className="control-group-title">
                  <span>Active Simulation Target</span>
                </div>
                <div className="shade-scope-toggle">
                  {[
                    { id: 'both', label: 'Both Jaws' },
                    { id: 'upper', label: 'Upper Only' },
                    { id: 'lower', label: 'Lower Only' }
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`shade-scope-btn ${activeTarget === t.id ? 'active' : ''}`}
                      onClick={() => setActiveTarget(t.id)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Tooth Shade & Whitening Quick Selector */}
            <div className="control-group">
              <div className="control-group-title">
                <span>Tooth Shade &amp; Whitening</span>
                <span className="tag-badge cyan" style={{ fontSize: 10 }}>
                  {activeTarget === 'lower' ? (globalShadeLower || globalShade) : globalShade}
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
                {[
                  { id: 'BL1', label: 'BL1 Hollywood', hex: '#FAF8F3' },
                  { id: 'BL2', label: 'BL2 White', hex: '#F5F2EA' },
                  { id: 'BL3', label: 'BL3 Natural', hex: '#EFECE0' },
                  { id: 'B1', label: 'B1 Light', hex: '#F0E9D5' },
                  { id: 'A1', label: 'A1 Standard', hex: '#EAE0CA' },
                  { id: 'A2', label: 'A2 Warm', hex: '#DECFAE' },
                ].map((s) => {
                  const curShade = activeTarget === 'lower' ? (globalShadeLower || globalShade) : globalShade
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={`shade-chip ${curShade === s.id ? 'active' : ''}`}
                      style={{ flex: '1 1 30%', fontSize: 10, padding: '3px 6px' }}
                      onClick={() => {
                        if (activeTarget !== 'lower') onChangeGlobalShade?.(s.id)
                        if (activeTarget !== 'upper') onChangeGlobalShadeLower?.(s.id)
                      }}
                      title={s.label}
                    >
                      <span className="shade-swatch" style={{ backgroundColor: s.hex }} />
                      <span>{s.id}</span>
                    </button>
                  )
                })}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, background: 'var(--bg-hover)', padding: '5px 8px', borderRadius: 4 }}>
                <span style={{ color: 'var(--text-muted)' }}>Custom Color:</span>
                <input
                  type="color"
                  value={
                    VITA_SHADES.find((s) => s.id === (activeTarget === 'lower' ? (globalShadeLower || globalShade) : globalShade))?.hex ||
                    ((activeTarget === 'lower' ? (globalShadeLower || globalShade) : globalShade)?.startsWith('#')
                      ? (activeTarget === 'lower' ? (globalShadeLower || globalShade) : globalShade)
                      : '#FAF8F3')
                  }
                  onChange={(e) => {
                    if (activeTarget !== 'lower') onChangeGlobalShade?.(e.target.value)
                    if (activeTarget !== 'upper') onChangeGlobalShadeLower?.(e.target.value)
                  }}
                  style={{ width: 22, height: 22, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                />
              </div>
            </div>

            {/* Camera & Opacity */}
            <div className="control-group">
              <div className="control-group-title">Display &amp; Camera (Photo B)</div>

              <div className="slider-row">
                <span className="slider-label">Model Opacity</span>
                <div className="slider-input-wrap">
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={opacityB}
                    onChange={(e) => onChangeOpacityB(+e.target.value)}
                    className="slider-track"
                  />
                </div>
                <span className="slider-val">{Math.round(opacityB * 100)}%</span>
              </div>

              <div className="slider-row">
                <span className="slider-label">Camera FOV</span>
                <div className="slider-input-wrap">
                  <input
                    type="range"
                    min="15"
                    max="85"
                    step="1"
                    value={fovB}
                    onChange={(e) => onChangeFovB(+e.target.value)}
                    className="slider-track"
                  />
                </div>
                <span className="slider-val">{fovB}°</span>
              </div>
            </div>

            {/* Translation */}
            <div className="control-group">
              <div className="control-group-title">
                <span>Placement Translation (mm)</span>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  style={{ padding: '1px 6px', fontSize: 10 }}
                  onClick={() => applyDeltaBChange((d) => ({ ...d, t: [0, 0, 0] }))}
                >
                  Reset Pos
                </button>
              </div>

              {['Move X', 'Move Y', 'Depth Z'].map((label, idx) => (
                <div key={label} className="slider-row">
                  <span className="slider-label">{label}</span>
                  <div className="slider-input-wrap">
                    <input
                      type="range"
                      min={idx === 2 ? -150 : -60}
                      max={idx === 2 ? 150 : 60}
                      step={idx === 2 ? 0.5 : 0.2}
                      value={activeDeltaB.t[idx]}
                      onChange={(e) => updateBTrans(idx, +e.target.value)}
                      className="slider-track"
                    />
                  </div>
                  <span className="slider-val">{activeDeltaB.t[idx].toFixed(1)} mm</span>
                </div>
              ))}
            </div>

            {/* Rotation & Scale */}
            <div className="control-group">
              <div className="control-group-title">
                <span>Orientation &amp; Scale</span>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  style={{ padding: '1px 6px', fontSize: 10 }}
                  onClick={() => applyDeltaBChange((d) => ({ ...d, rot: [0, 0, 0], scale: 1 }))}
                >
                  Reset Rot
                </button>
              </div>

              {['Pitch (X)', 'Yaw (Y)', 'Roll (Z)'].map((label, idx) => (
                <div key={label} className="slider-row">
                  <span className="slider-label">{label}</span>
                  <div className="slider-input-wrap">
                    <input
                      type="range"
                      min="-30"
                      max="30"
                      step="0.5"
                      value={activeDeltaB.rot[idx]}
                      onChange={(e) => updateBRot(idx, +e.target.value)}
                      className="slider-track"
                    />
                  </div>
                  <span className="slider-val">{activeDeltaB.rot[idx].toFixed(1)}°</span>
                </div>
              ))}

              <div className="slider-row">
                <span className="slider-label">Scale Factor</span>
                <div className="slider-input-wrap">
                  <input
                    type="range"
                    min="0.5"
                    max="1.8"
                    step="0.01"
                    value={activeDeltaB.scale}
                    onChange={(e) => updateBScale(+e.target.value)}
                    className="slider-track"
                  />
                </div>
                <span className="slider-val">{activeDeltaB.scale.toFixed(2)}×</span>
              </div>
            </div>

            <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onSavePlacement}
                disabled={isBusy}
              >
                Save Placement to Session
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={onProceedToCompare}
                disabled={isBusy}
              >
                Open Before / After Comparison &amp; Export →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
