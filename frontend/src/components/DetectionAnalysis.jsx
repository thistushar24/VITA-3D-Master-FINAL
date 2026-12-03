import React, { useEffect, useRef, useState } from 'react'

const toImgCoords = (e, canvas, w, h) => {
  const r = canvas.getBoundingClientRect()
  return [
    Math.max(0, Math.min(w - 1, ((e.clientX - r.left) * w) / r.width)),
    Math.max(0, Math.min(h - 1, ((e.clientY - r.top) * h) / r.height))
  ]
}

export default function DetectionAnalysis({
  photoA,
  analysis,
  onUpdateAnnotations,
  onRunMatch,
  fov,
  onChangeFov,
  jawMode = 'both',
  onChangeJawMode,
  isBusy
}) {
  const canvasRef = useRef(null)
  const draggingCanine = useRef({ jaw: null, index: -1 })
  const [drawMode, setDrawMode] = useState(false)
  const [activeDrawJaw, setActiveDrawJaw] = useState('upper') // 'upper' | 'lower'
  const [draftPolygon, setDraftPolygon] = useState([])
  const [imgObj, setImgObj] = useState(null)

  useEffect(() => {
    if (jawMode === 'lower') setActiveDrawJaw('lower')
    else if (jawMode === 'upper') setActiveDrawJaw('upper')
  }, [jawMode])

  // Load image element
  useEffect(() => {
    if (!photoA?.url) return
    const img = new Image()
    img.onload = () => setImgObj(img)
    img.src = photoA.url
  }, [photoA?.url])

  // Canvas render loop for annotations
  useEffect(() => {
    if (!imgObj || !canvasRef.current || !analysis) return
    const cv = canvasRef.current
    const ctx = cv.getContext('2d')
    const w = photoA.width
    const h = photoA.height

    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(imgObj, 0, 0, w, h)

    const drawPolys = (polys, stroke, fill) => {
      if (!polys || polys.length === 0) return
      ctx.lineWidth = 3
      ctx.strokeStyle = stroke
      ctx.fillStyle = fill
      polys.forEach((poly) => {
        if (!poly || poly.length < 3) return
        ctx.beginPath()
        poly.forEach((pt, i) => {
          if (i === 0) ctx.moveTo(pt[0], pt[1])
          else ctx.lineTo(pt[0], pt[1])
        })
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      })
    }

    if (jawMode !== 'lower') {
      drawPolys(analysis.mask_polygons, '#06b6d4', 'rgba(6, 182, 212, 0.15)')
    }
    if (jawMode !== 'upper') {
      drawPolys(analysis.mask_polygons_lower, '#10b981', 'rgba(16, 185, 129, 0.15)')
    }

    // Render draft polygon if user is drawing (Amber/Yellow)
    if (draftPolygon.length > 0) {
      ctx.strokeStyle = activeDrawJaw === 'lower' ? '#34d399' : '#f59e0b'
      ctx.lineWidth = 3
      ctx.setLineDash([6, 3])
      ctx.beginPath()
      draftPolygon.forEach((pt, i) => {
        if (i === 0) ctx.moveTo(pt[0], pt[1])
        else ctx.lineTo(pt[0], pt[1])
      })
      ctx.stroke()
      ctx.setLineDash([])

      // Draw draft vertices
      draftPolygon.forEach(([x, y]) => {
        ctx.fillStyle = activeDrawJaw === 'lower' ? '#34d399' : '#f59e0b'
        ctx.beginPath()
        ctx.arc(x, y, 4, 0, 2 * Math.PI)
        ctx.fill()
      })
    }

    const drawCanines = (canines, labels, color, glow) => {
      ;(canines || []).forEach((pt, idx) => {
        const label = labels[idx]
        ctx.fillStyle = glow
        ctx.beginPath()
        ctx.arc(pt[0], pt[1], 18, 0, 2 * Math.PI)
        ctx.fill()

        ctx.fillStyle = color
        ctx.strokeStyle = '#000000'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(pt[0], pt[1], 9, 0, 2 * Math.PI)
        ctx.fill()
        ctx.stroke()

        ctx.strokeStyle = '#000'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(pt[0] - 5, pt[1]); ctx.lineTo(pt[0] + 5, pt[1])
        ctx.moveTo(pt[0], pt[1] - 5); ctx.lineTo(pt[0], pt[1] + 5)
        ctx.stroke()

        ctx.fillStyle = 'rgba(38, 42, 40, 0.85)'
        ctx.strokeStyle = color
        ctx.lineWidth = 1.5
        const textX = pt[0] + 14
        const textY = pt[1] - 8
        ctx.fillRect(textX, textY - 14, 48, 20)
        ctx.strokeRect(textX, textY - 14, 48, 20)

        ctx.fillStyle = color
        ctx.font = 'bold 12px ui-monospace, monospace'
        ctx.fillText(label, textX + 4, textY)
      })
    }

    if (jawMode !== 'lower') {
      drawCanines(analysis.canines, ['R (13)', 'L (23)'], '#facc15', 'rgba(250, 204, 21, 0.3)')
    }
    if (jawMode !== 'upper') {
      drawCanines(analysis.canines_lower, ['R (43)', 'L (33)'], '#f472b6', 'rgba(244, 114, 182, 0.3)')
    }
  }, [imgObj, analysis, draftPolygon, photoA, jawMode, activeDrawJaw])

  const handlePointerDown = (e) => {
    if (!canvasRef.current) return
    const [x, y] = toImgCoords(e, canvasRef.current, photoA.width, photoA.height)

    if (drawMode) {
      setDraftPolygon((prev) => [...prev, [Math.round(x), Math.round(y)]])
      return
    }

    const cvRect = canvasRef.current.getBoundingClientRect()
    const scaleFactor = photoA.width / cvRect.width
    const hitRadius = 28 * scaleFactor

    const candidates = []
    if (jawMode !== 'lower') {
      ;(analysis.canines || []).forEach(([cx, cy], idx) => {
        candidates.push({ jaw: 'upper', index: idx, d: Math.hypot(cx - x, cy - y) })
      })
    }
    if (jawMode !== 'upper') {
      ;(analysis.canines_lower || []).forEach(([cx, cy], idx) => {
        candidates.push({ jaw: 'lower', index: idx, d: Math.hypot(cx - x, cy - y) })
      })
    }
    candidates.sort((a, b) => a.d - b.d)
    if (candidates.length > 0 && candidates[0].d < hitRadius) {
      draggingCanine.current = { jaw: candidates[0].jaw, index: candidates[0].index }
      canvasRef.current.setPointerCapture(e.pointerId)
    }
  }

  const handlePointerMove = (e) => {
    const { jaw, index } = draggingCanine.current
    if (!jaw || index < 0 || !canvasRef.current) return
    const [x, y] = toImgCoords(e, canvasRef.current, photoA.width, photoA.height)
    if (jaw === 'lower') {
      const updated = (analysis.canines_lower || []).map((pt, i) =>
        i === index ? [Math.round(x), Math.round(y)] : pt
      )
      onUpdateAnnotations({ canines_lower: updated }, false)
    } else {
      const updated = (analysis.canines || []).map((pt, i) =>
        i === index ? [Math.round(x), Math.round(y)] : pt
      )
      onUpdateAnnotations({ canines: updated }, false)
    }
  }

  const handlePointerUp = () => {
    const { jaw } = draggingCanine.current
    if (jaw) {
      draggingCanine.current = { jaw: null, index: -1 }
      if (jaw === 'lower') {
        onUpdateAnnotations({ canines_lower: analysis.canines_lower }, true)
      } else {
        onUpdateAnnotations({ canines: analysis.canines }, true)
      }
    }
  }

  const handleClosePolygon = () => {
    if (draftPolygon.length < 3) return
    if (activeDrawJaw === 'lower') {
      const newPolys = [...(analysis.mask_polygons_lower || []), draftPolygon]
      setDraftPolygon([])
      setDrawMode(false)
      onUpdateAnnotations({ mask_polygons_lower: newPolys }, true)
    } else {
      const newPolys = [...(analysis.mask_polygons || []), draftPolygon]
      setDraftPolygon([])
      setDrawMode(false)
      onUpdateAnnotations({ mask_polygons: newPolys }, true)
    }
  }

  const handleClearPolygons = () => {
    setDraftPolygon([])
    setDrawMode(false)
    if (activeDrawJaw === 'lower') {
      onUpdateAnnotations({ mask_polygons_lower: [] }, true)
    } else {
      onUpdateAnnotations({ mask_polygons: [] }, true)
    }
  }

  const confidence = analysis?.confidence || 'none'
  const confidenceColor = confidence === 'high' ? 'green' : confidence === 'moderate' ? 'cyan' : 'amber'
  const hasUpperReady = analysis?.canines?.length === 2
  const hasLowerReady = analysis?.canines_lower?.length === 2
  const canProceedMatch =
    jawMode === 'both' ? (hasUpperReady && hasLowerReady)
    : jawMode === 'lower' ? hasLowerReady
    : hasUpperReady

  return (
    <div className="clinical-card">
      <div className="clinical-card-header">
        <div>
          <div className="card-eyebrow">Stage 02 · Anatomical Landmarking</div>
          <h2 className="card-title">
            Dental Image Analysis &amp; <em>Anatomical Detections</em>
          </h2>
          <p className="card-description">
            Inspect detected maxillary (13, 23) and mandibular (43, 33) tooth contours and canine landmarks. Drag the canine markers to fine-tune accuracy before 3D model selection.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className={`tag-badge ${confidenceColor}`}>
            Confidence: {confidence.toUpperCase()}
          </span>
          <span className="file-meta">Source: {analysis?.source || 'Automatic CV'}</span>
        </div>
      </div>

      <div className="workspace-grid">
        {/* Visual Inspection Viewport */}
        <div className="viewport-panel">
          <div className="viewport-toolbar">
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {drawMode
                ? `Click on photograph to trace ${activeDrawJaw.toUpperCase()} contour vertices.`
                : 'Hover and drag upper (13, 23) or lower (43, 33) canine markers.'}
            </span>
            <div className="viewport-tools">
              {jawMode === 'both' && (
                <div className="shade-scope-toggle" style={{ padding: 2 }}>
                  <button
                    type="button"
                    className={`shade-scope-btn ${activeDrawJaw === 'upper' ? 'active' : ''}`}
                    style={{ fontSize: 10, padding: '2px 8px' }}
                    onClick={() => { setActiveDrawJaw('upper'); setDraftPolygon([]) }}
                  >
                    Upper Target
                  </button>
                  <button
                    type="button"
                    className={`shade-scope-btn ${activeDrawJaw === 'lower' ? 'active' : ''}`}
                    style={{ fontSize: 10, padding: '2px 8px' }}
                    onClick={() => { setActiveDrawJaw('lower'); setDraftPolygon([]) }}
                  >
                    Lower Target
                  </button>
                </div>
              )}
              <button
                type="button"
                className={`btn btn-sm ${drawMode ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => { setDrawMode(!drawMode); setDraftPolygon([]) }}
                disabled={isBusy}
              >
                {drawMode ? 'Cancel Drawing' : `Draw ${activeDrawJaw === 'lower' ? 'Lower' : 'Upper'} Outline`}
              </button>
              {drawMode && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={handleClosePolygon}
                  disabled={draftPolygon.length < 3 || isBusy}
                >
                  Close &amp; Save ({draftPolygon.length} pts)
                </button>
              )}
              {!drawMode && ((activeDrawJaw === 'lower' ? analysis?.mask_polygons_lower?.length : analysis?.mask_polygons?.length) || 0) > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={handleClearPolygons}
                  disabled={isBusy}
                >
                  Clear {activeDrawJaw === 'lower' ? 'Lower' : 'Upper'} Contours
                </button>
              )}
            </div>
          </div>

          <div className="canvas-container">
            <canvas
              ref={canvasRef}
              width={photoA.width}
              height={photoA.height}
              style={{ cursor: drawMode ? 'crosshair' : draggingCanine.current.jaw ? 'grabbing' : 'grab' }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
            />
            <div className="canvas-floating-legend">
              {jawMode !== 'lower' && (
                <>
                  <div className="legend-item">
                    <span className="legend-dot" style={{ background: '#06b6d4' }}></span>
                    <span>Upper Region</span>
                  </div>
                  <div className="legend-item">
                    <span className="legend-dot" style={{ background: '#facc15' }}></span>
                    <span>Upper Canines (13, 23)</span>
                  </div>
                </>
              )}
              {jawMode !== 'upper' && (
                <>
                  <div className="legend-item">
                    <span className="legend-dot" style={{ background: '#10b981' }}></span>
                    <span>Lower Region</span>
                  </div>
                  <div className="legend-item">
                    <span className="legend-dot" style={{ background: '#f472b6' }}></span>
                    <span>Lower Canines (43, 33)</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Diagnostic Parameters & Actions */}
        <div className="controls-panel">
          <div className="control-group">
            <div className="control-group-title">Active Jaw Scope</div>
            <div className="shade-scope-toggle" style={{ marginBottom: 8 }}>
              {[
                { id: 'both', label: 'Both Jaws' },
                { id: 'upper', label: 'Upper Only' },
                { id: 'lower', label: 'Lower Only' }
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`shade-scope-btn ${jawMode === m.id ? 'active' : ''}`}
                  onClick={() => onChangeJawMode?.(m.id)}
                  disabled={isBusy}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {jawMode === 'both'
                ? 'Matches and aligns both Maxillary and Mandibular arches together.'
                : jawMode === 'lower'
                  ? 'Matches and aligns the Mandibular (Lower) arch.'
                  : 'Matches and aligns the Maxillary (Upper) arch.'}
            </p>
          </div>

          <div className="control-group">
            <div className="control-group-title">Detection Diagnostics</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div>• <strong>Method:</strong> Color &amp; contrast-guided GrabCut tooth segmentation</div>
              <div>• <strong>Upper Canines (13, 23):</strong> {hasUpperReady ? '2 detected / editable' : 'Missing'}</div>
              <div>• <strong>Lower Canines (43, 33):</strong> {hasLowerReady ? '2 detected / editable' : 'Missing'}</div>
              <div>• <strong>Contours:</strong> {analysis?.mask_polygons?.length || 0} upper · {analysis?.mask_polygons_lower?.length || 0} lower</div>
              {(analysis?.notes || []).map((note, idx) => (
                <div key={idx} style={{ color: 'var(--accent-amber)', fontSize: 12 }}>
                  ⚠ {note}
                </div>
              ))}
            </div>
          </div>

          <div className="control-group">
            <div className="control-group-title">Camera Model Approximation</div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
              Because consumer photographs lack intrinsic sensor calibration, an approximate pinhole camera model is utilized.
            </p>
            <div className="slider-row">
              <span className="slider-label">FOV (deg)</span>
              <div className="slider-input-wrap">
                <input
                  type="range"
                  min="20"
                  max="80"
                  step="1"
                  value={fov}
                  onChange={(e) => onChangeFov(+e.target.value)}
                  className="slider-track"
                />
              </div>
              <span className="slider-val">{fov}°</span>
            </div>
          </div>

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onRunMatch}
              disabled={isBusy || !canProceedMatch}
            >
              {jawMode === 'both'
                ? 'Select Best Upper & Lower 3D Models →'
                : jawMode === 'lower'
                  ? 'Select Best Lower 3D Model →'
                  : 'Select Best Upper 3D Model →'}
            </button>
            <p style={{ fontSize: 11, color: 'var(--text-dim)', textAlign: 'center' }}>
              Requires 2 canine landmarks per active jaw to perform silhouette matching &amp; registration ranking.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
