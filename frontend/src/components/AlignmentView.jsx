import React, { useEffect, useMemo, useRef, useState } from 'react'
import { drawMeshes } from '../draw.js'
import { projectVerts } from '../geom.js'
import { VITA_SHADES, hexToRgb } from '../shades.js'

const shadeRgb = (shade, fallback = '#F5F2EA') => {
  const hex = VITA_SHADES.find((s) => s.id === shade)?.hex || (shade?.startsWith('#') ? shade : fallback)
  return hexToRgb(hex)
}

export default function AlignmentView({
  photoA,
  mesh,
  poseA,
  cameraK,
  delta,
  onChangeDelta,
  registrationInfo,
  analysisCanines,
  meshLower,
  poseLowerA,
  cameraKLower,
  deltaLower,
  onChangeDeltaLower,
  registrationInfoLower,
  analysisCaninesLower,
  onSnapHistory,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onReset,
  onConfirmAlignment,
  isBusy,
  globalShade = 'BL2',
  globalShadeLower = 'BL2'
}) {
  const canvasRef = useRef(null)
  const [alpha, setAlpha] = useState(0.65)
  const [zoom, setZoom] = useState(1)
  const [wireframe, setWireframe] = useState(false)
  const [imgObj, setImgObj] = useState(null)

  const hasUpper = Boolean(mesh && poseA && cameraK)
  const hasLower = Boolean(meshLower && poseLowerA && cameraKLower)
  const hasBoth = hasUpper && hasLower

  const [activeTarget, setActiveTarget] = useState(hasBoth ? 'both' : hasLower ? 'lower' : 'upper')
  const [showUpper, setShowUpper] = useState(true)
  const [showLower, setShowLower] = useState(true)

  useEffect(() => {
    if (hasBoth) return
    if (hasLower && !hasUpper) setActiveTarget('lower')
    else if (hasUpper && !hasLower) setActiveTarget('upper')
  }, [hasUpper, hasLower, hasBoth])

  // Load image
  useEffect(() => {
    if (!photoA?.url) return
    const img = new Image()
    img.onload = () => setImgObj(img)
    img.src = photoA.url
  }, [photoA?.url])

  const V0 = useMemo(() => (mesh ? Float32Array.from(mesh.vertices) : null), [mesh])
  const V0Lower = useMemo(() => (meshLower ? Float32Array.from(meshLower.vertices) : null), [meshLower])

  // Canvas rendering loop
  useEffect(() => {
    if (!imgObj || !canvasRef.current) return
    if (!hasUpper && !hasLower) return
    const cv = canvasRef.current
    const ctx = cv.getContext('2d')
    const w = photoA.width
    const h = photoA.height

    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(imgObj, 0, 0, w, h)

    const items = []
    if (hasUpper && showUpper && V0) {
      items.push({
        mesh,
        V: V0,
        pose: poseA,
        K: cameraK,
        alpha,
        wire: wireframe,
        color: shadeRgb(globalShade)
      })
    }
    if (hasLower && showLower && V0Lower) {
      items.push({
        mesh: meshLower,
        V: V0Lower,
        pose: poseLowerA,
        K: cameraKLower,
        alpha,
        wire: wireframe,
        color: shadeRgb(globalShadeLower || globalShade)
      })
    }
    drawMeshes(ctx, items)

    const drawCross = (pts, stroke) => {
      if (!pts || pts.length !== 2) return
      pts.forEach(([cx, cy]) => {
        ctx.strokeStyle = stroke
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.moveTo(cx - 16, cy); ctx.lineTo(cx + 16, cy)
        ctx.moveTo(cx, cy - 16); ctx.lineTo(cx, cy + 16)
        ctx.stroke()
      })
    }

    const drawModelCanines = (m, fdis, pose, K, stroke) => {
      if (!m?.teeth || !pose || !K) return
      fdis.forEach((fdi) => {
        if (m.teeth[fdi]) {
          const { uv, z } = projectVerts(Float32Array.from(m.teeth[fdi]), pose, K)
          if (z[0] > 1) {
            ctx.strokeStyle = stroke
            ctx.lineWidth = 2.5
            ctx.beginPath()
            ctx.arc(uv[0], uv[1], 12, 0, 2 * Math.PI)
            ctx.stroke()
          }
        }
      })
    }

    if (hasUpper && showUpper) {
      drawCross(analysisCanines, '#facc15')
      drawModelCanines(mesh, [13, 23], poseA, cameraK, '#f97316')
    }
    if (hasLower && showLower) {
      drawCross(analysisCaninesLower, '#f472b6')
      drawModelCanines(meshLower, [43, 33], poseLowerA, cameraKLower, '#10b981')
    }
  }, [
    imgObj, photoA, hasUpper, hasLower, showUpper, showLower,
    mesh, V0, poseA, cameraK, analysisCanines, globalShade,
    meshLower, V0Lower, poseLowerA, cameraKLower, analysisCaninesLower, globalShadeLower,
    alpha, wireframe
  ])

  const activeDelta = activeTarget === 'lower' ? deltaLower : delta

  const applyDeltaChange = (updater) => {
    if (activeTarget === 'upper' || activeTarget === 'both') {
      onChangeDelta?.((prev) => updater(prev))
    }
    if (activeTarget === 'lower' || activeTarget === 'both') {
      onChangeDeltaLower?.((prev) => updater(prev))
    }
  }

  const updateTranslation = (axisIdx, nextVal) => {
    const prevVal = activeDelta.t[axisIdx]
    const diff = nextVal - prevVal
    applyDeltaChange((d) => {
      const nt = [...d.t]
      nt[axisIdx] = +(nt[axisIdx] + diff).toFixed(2)
      return { ...d, t: nt }
    })
  }

  const updateRotation = (axisIdx, nextVal) => {
    const prevVal = activeDelta.rot[axisIdx]
    const diff = nextVal - prevVal
    applyDeltaChange((d) => {
      const nr = [...d.rot]
      nr[axisIdx] = +(nr[axisIdx] + diff).toFixed(1)
      return { ...d, rot: nr }
    })
  }

  const updateScale = (nextVal) => {
    const prevVal = activeDelta.scale || 1
    const ratio = nextVal / Math.max(prevVal, 1e-4)
    applyDeltaChange((d) => ({
      ...d,
      scale: +Math.max(0.7, Math.min(1.4, (d.scale || 1) * ratio)).toFixed(3)
    }))
  }

  const metricsUp = registrationInfo?.report?.metrics
  const metricsLo = registrationInfoLower?.report?.metrics
  const activeMetrics = activeTarget === 'lower' ? metricsLo : metricsUp
  const iou = activeMetrics?.silhouette_iou
  const rmse = activeMetrics?.landmark_rmse_px

  return (
    <div className="clinical-card">
      <div className="clinical-card-header">
        <div>
          <div className="card-eyebrow">Stage 04 · 2D–3D Registration</div>
          <h2 className="card-title">
            Photo A Registration &amp; <em>Manual 3D Alignment</em>
          </h2>
          <p className="card-description">
            Overlay the selected upper and lower dental arches over Photo A. Adjust 6-DOF position, orientation, and scale individually or together.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {iou !== undefined && iou !== null && (
            <span className="tag-badge cyan">
              {activeTarget === 'lower' ? 'Lower ' : hasBoth ? 'Upper ' : ''}IoU: {(iou * 100).toFixed(1)}%
            </span>
          )}
          {metricsLo?.silhouette_iou !== undefined && metricsLo?.silhouette_iou !== null && activeTarget !== 'lower' && hasLower && (
            <span className="tag-badge green">
              Lower IoU: {(metricsLo.silhouette_iou * 100).toFixed(1)}%
            </span>
          )}
          {rmse !== undefined && rmse !== null && (
            <span className="tag-badge amber">
              Canine Error: {rmse.toFixed(1)} px
            </span>
          )}
          <span className="tag-badge green">
            Mode: {(activeTarget === 'lower' ? registrationInfoLower?.mode : registrationInfo?.mode) || 'Manual'}
          </span>
        </div>
      </div>

      <div className="workspace-grid">
        {/* Left Viewport: Canvas Alignment with Zoom */}
        <div className="viewport-panel">
          <div className="viewport-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Opacity:</span>
              <div style={{ display: 'flex', gap: 4 }}>
                {[0.3, 0.5, 0.7, 0.9].map((val) => (
                  <button
                    key={val}
                    type="button"
                    className={`btn btn-sm ${Math.abs(alpha - val) < 0.05 ? 'btn-primary' : 'btn-outline'}`}
                    style={{ padding: '2px 8px', fontSize: 11 }}
                    onClick={() => setAlpha(val)}
                  >
                    {Math.round(val * 100)}%
                  </button>
                ))}
              </div>
              {hasBoth && (
                <div style={{ display: 'flex', gap: 8, marginLeft: 8, fontSize: 11 }}>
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
                className={`btn btn-sm ${wireframe ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setWireframe(!wireframe)}
              >
                {wireframe ? 'Surface View' : 'Wireframe'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => onUndo(activeTarget)}
                disabled={!canUndo || isBusy}
                title="Undo last adjustment"
              >
                Undo
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => onRedo(activeTarget)}
                disabled={!canRedo || isBusy}
                title="Redo adjustment"
              >
                Redo
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => onReset(activeTarget)}
                disabled={isBusy}
                title="Reset manual adjustments to automated starting pose"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="zoomwrap">
            <canvas
              ref={canvasRef}
              width={photoA.width}
              height={photoA.height}
              style={{
                width: `${zoom * 100}%`,
                maxWidth: 'none',
                display: 'block'
              }}
            />
          </div>

          <div className="canvas-floating-legend" style={{ position: 'relative', bottom: 'auto', left: 'auto', background: 'var(--bg-card-subtle)', borderRadius: 0, borderLeft: 'none', borderRight: 'none', borderBottom: 'none', flexWrap: 'wrap' }}>
            {hasUpper && (
              <>
                <div className="legend-item">
                  <span className="legend-dot" style={{ background: '#facc15' }}></span>
                  <span>Upper Ref (13, 23 +)</span>
                </div>
                <div className="legend-item">
                  <span className="legend-dot" style={{ background: '#f97316' }}></span>
                  <span>Upper 3D (○)</span>
                </div>
              </>
            )}
            {hasLower && (
              <>
                <div className="legend-item">
                  <span className="legend-dot" style={{ background: '#f472b6' }}></span>
                  <span>Lower Ref (43, 33 +)</span>
                </div>
                <div className="legend-item">
                  <span className="legend-dot" style={{ background: '#10b981' }}></span>
                  <span>Lower 3D (○)</span>
                </div>
              </>
            )}
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11 }}>Zoom:</span>
              <input
                type="range"
                min="1"
                max="3"
                step="0.1"
                value={zoom}
                onChange={(e) => setZoom(+e.target.value)}
                style={{ width: 80 }}
              />
              <span style={{ fontSize: 11, fontFamily: 'monospace' }}>{zoom.toFixed(1)}×</span>
            </div>
          </div>
        </div>

        {/* Right Controls Panel: 6-DOF Parameters */}
        <div className="controls-panel">
          {hasBoth && (
            <div className="control-group">
              <div className="control-group-title">
                <span>Active Alignment Target</span>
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

          {/* Translation controls */}
          <div className="control-group">
            <div className="control-group-title">
              <span>Position Translation (mm)</span>
            </div>

            <div className="slider-row">
              <span className="slider-label">Move X (L/R)</span>
              <div className="slider-input-wrap">
                <input
                  type="range"
                  min="-35"
                  max="35"
                  step="0.2"
                  value={activeDelta.t[0]}
                  onPointerDown={() => onSnapHistory(activeTarget)}
                  onChange={(e) => updateTranslation(0, +e.target.value)}
                  className="slider-track"
                />
              </div>
              <span className="slider-val">{activeDelta.t[0].toFixed(1)} mm</span>
            </div>

            <div className="slider-row">
              <span className="slider-label">Move Y (U/D)</span>
              <div className="slider-input-wrap">
                <input
                  type="range"
                  min="-35"
                  max="35"
                  step="0.2"
                  value={activeDelta.t[1]}
                  onPointerDown={() => onSnapHistory(activeTarget)}
                  onChange={(e) => updateTranslation(1, +e.target.value)}
                  className="slider-track"
                />
              </div>
              <span className="slider-val">{activeDelta.t[1].toFixed(1)} mm</span>
            </div>

            <div className="slider-row">
              <span className="slider-label">Depth Z (In/Out)</span>
              <div className="slider-input-wrap">
                <input
                  type="range"
                  min="-60"
                  max="60"
                  step="0.5"
                  value={activeDelta.t[2]}
                  onPointerDown={() => onSnapHistory(activeTarget)}
                  onChange={(e) => updateTranslation(2, +e.target.value)}
                  className="slider-track"
                />
              </div>
              <span className="slider-val">{activeDelta.t[2].toFixed(1)} mm</span>
            </div>
          </div>

          {/* Orientation & Scale controls */}
          <div className="control-group">
            <div className="control-group-title">
              <span>Orientation &amp; Scale</span>
            </div>

            <div className="slider-row">
              <span className="slider-label">Pitch / Tilt (X)</span>
              <div className="slider-input-wrap">
                <input
                  type="range"
                  min="-30"
                  max="30"
                  step="0.5"
                  value={activeDelta.rot[0]}
                  onPointerDown={() => onSnapHistory(activeTarget)}
                  onChange={(e) => updateRotation(0, +e.target.value)}
                  className="slider-track"
                />
              </div>
              <span className="slider-val">{activeDelta.rot[0].toFixed(1)}°</span>
            </div>

            <div className="slider-row">
              <span className="slider-label">Yaw / Turn (Y)</span>
              <div className="slider-input-wrap">
                <input
                  type="range"
                  min="-30"
                  max="30"
                  step="0.5"
                  value={activeDelta.rot[1]}
                  onPointerDown={() => onSnapHistory(activeTarget)}
                  onChange={(e) => updateRotation(1, +e.target.value)}
                  className="slider-track"
                />
              </div>
              <span className="slider-val">{activeDelta.rot[1].toFixed(1)}°</span>
            </div>

            <div className="slider-row">
              <span className="slider-label">Roll (Z)</span>
              <div className="slider-input-wrap">
                <input
                  type="range"
                  min="-30"
                  max="30"
                  step="0.5"
                  value={activeDelta.rot[2]}
                  onPointerDown={() => onSnapHistory(activeTarget)}
                  onChange={(e) => updateRotation(2, +e.target.value)}
                  className="slider-track"
                />
              </div>
              <span className="slider-val">{activeDelta.rot[2].toFixed(1)}°</span>
            </div>

            <div className="slider-row">
              <span className="slider-label">Uniform Scale</span>
              <div className="slider-input-wrap">
                <input
                  type="range"
                  min="0.80"
                  max="1.25"
                  step="0.005"
                  value={activeDelta.scale}
                  onPointerDown={() => onSnapHistory(activeTarget)}
                  onChange={(e) => updateScale(+e.target.value)}
                  className="slider-track"
                />
              </div>
              <span className="slider-val">{activeDelta.scale.toFixed(2)}×</span>
            </div>
          </div>

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={onConfirmAlignment}
              disabled={isBusy}
            >
              Confirm Alignment{hasBoth ? ' (Both Jaws)' : ''} &amp; Open 3D Editor →
            </button>
            <p style={{ fontSize: 11, color: 'var(--text-dim)', textAlign: 'center' }}>
              Confirmation creates non-destructive session working copies (v1). Original dental library assets remain untouched.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
