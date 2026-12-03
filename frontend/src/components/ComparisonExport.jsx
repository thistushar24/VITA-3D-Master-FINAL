import React, { useEffect, useMemo, useRef, useState } from 'react'
import { drawMeshes } from '../draw.js'
import { basePoseForB, composePose, pinhole, relativeLowerPoseForB } from '../geom.js'
import { VITA_SHADES, hexToRgb } from '../shades.js'

const shadeRgb = (shade, fallback = '#F5F2EA') => {
  const hex = VITA_SHADES.find((s) => s.id === shade)?.hex || (shade?.startsWith('#') ? shade : fallback)
  return hexToRgb(hex)
}

export default function ComparisonExport({
  photoB,
  mesh,
  Vedit,
  alignmentA,
  meshLower,
  VeditLower,
  alignmentALower,
  crop,
  fovB,
  deltaB,
  deltaLowerB,
  opacityB,
  layerOrder,
  maskPolygons,
  sessionData,
  isBusy,
  globalShade = 'BL2',
  globalShadeLower = 'BL2',
  toothShades = {}
}) {
  const [compareMode, setCompareMode] = useState('split') // 'split' | 'side' | 'toggle'
  const [viewMode, setViewMode] = useState('fit') // 'fit' (Enlarged Mouth) | 'full' (Full Face Photo B)
  const [splitPercent, setSplitPercent] = useState(50)
  const [toggleState, setToggleState] = useState(false) // false: After, true: Before
  const [exportSuccess, setExportSuccess] = useState('')
  const [imgBObj, setImgBObj] = useState(null)

  const splitCanvasRef = useRef(null)
  const sideBeforeRef = useRef(null)
  const sideAfterRef = useRef(null)
  const toggleCanvasRef = useRef(null)

  const hasUpper = Boolean(mesh && Vedit && alignmentA)
  const hasLower = Boolean(meshLower && VeditLower && alignmentALower)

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

  // Pose calculations
  const baseB = useMemo(() => basePoseForB(mesh, alignmentA, crop, KB), [mesh, alignmentA, crop, KB])
  const baseLowerB = useMemo(
    () => relativeLowerPoseForB(baseB, alignmentA, alignmentALower, meshLower, crop, KB),
    [baseB, alignmentA, alignmentALower, meshLower, crop, KB]
  )

  const poseB = useMemo(() => (baseB ? composePose(baseB, deltaB) : null), [baseB, deltaB])
  const poseLowerB = useMemo(() => (baseLowerB ? composePose(baseLowerB, deltaLowerB) : null), [baseLowerB, deltaLowerB])

  // Core render helper for clean simulation (used by both display and image export)
  const renderSimulationFrame = (canvas, { showSplit = false, splitPos = 50, showOriginalOnly = false, fullFace = false }) => {
    if (!canvas || !imgBObj || !crop || !KB) return
    if (!poseB && !poseLowerB) return
    const ctx = canvas.getContext('2d')
    const isFull = fullFace || viewMode === 'full'
    const cw = isFull ? photoB.width : crop[2]
    const ch = isFull ? photoB.height : crop[3]

    ctx.clearRect(0, 0, cw, ch)
    ctx.save()
    if (!isFull) {
      ctx.translate(-crop[0], -crop[1])
    }

    // Draw baseline Photo B
    ctx.drawImage(imgBObj, 0, 0)

    if (!showOriginalOnly) {
      const items = []
      if (hasUpper && poseB) {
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
      if (hasLower && poseLowerB) {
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
        renderModel()
        if (maskPolygons && maskPolygons.length > 0) {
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
        if (maskPolygons && maskPolygons.length > 0) {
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

      // If split comparison is active, reveal original on the right portion
      if (showSplit) {
        const splitX = isFull ? (cw * splitPos) / 100 : crop[0] + (crop[2] * splitPos) / 100
        const clipW = isFull ? cw - splitX : crop[2] - (splitX - crop[0])
        const clipH = isFull ? ch : crop[3]
        const clipY = isFull ? 0 : crop[1]
        ctx.save()
        ctx.beginPath()
        ctx.rect(splitX, clipY, clipW, clipH)
        ctx.clip()
        ctx.drawImage(imgBObj, 0, 0)
        ctx.restore()

        // Draw divider line
        ctx.strokeStyle = '#FAF9F6'
        ctx.lineWidth = 3
        ctx.shadowColor = 'rgba(0,0,0,0.8)'
        ctx.shadowBlur = 6
        ctx.beginPath()
        ctx.moveTo(splitX, clipY)
        ctx.lineTo(splitX, clipY + clipH)
        ctx.stroke()
      }
    }

    ctx.restore()
  }

  // Split View Canvas
  useEffect(() => {
    if (compareMode === 'split' && splitCanvasRef.current) {
      renderSimulationFrame(splitCanvasRef.current, { showSplit: true, splitPos: splitPercent })
    }
  }, [compareMode, splitPercent, imgBObj, crop, mesh, meshLower, poseB, poseLowerB, KB, opacityB, layerOrder, maskPolygons, viewMode, photoB, globalShade, globalShadeLower, toothShades])

  // Side-by-Side Canvases
  useEffect(() => {
    if (compareMode === 'side') {
      if (sideBeforeRef.current) {
        renderSimulationFrame(sideBeforeRef.current, { showOriginalOnly: true })
      }
      if (sideAfterRef.current) {
        renderSimulationFrame(sideAfterRef.current, { showOriginalOnly: false })
      }
    }
  }, [compareMode, imgBObj, crop, mesh, meshLower, poseB, poseLowerB, KB, opacityB, layerOrder, maskPolygons, viewMode, photoB, globalShade, globalShadeLower, toothShades])

  // Toggle Canvas
  useEffect(() => {
    if (compareMode === 'toggle' && toggleCanvasRef.current) {
      renderSimulationFrame(toggleCanvasRef.current, { showOriginalOnly: toggleState })
    }
  }, [compareMode, toggleState, imgBObj, crop, mesh, meshLower, poseB, poseLowerB, KB, opacityB, layerOrder, maskPolygons, viewMode, photoB, globalShade, globalShadeLower, toothShades])

  // Split Slider Pointer Drag
  const handleSplitPointerDown = (e) => {
    const cv = splitCanvasRef.current
    if (!cv) return
    const rect = cv.getBoundingClientRect()
    const updateSplit = (clientX) => {
      const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100))
      setSplitPercent(Math.round(pct))
    }
    updateSplit(e.clientX)

    const onMove = (ev) => updateSplit(ev.clientX)
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // High-Resolution Image Export (PNG / JPEG)
  const handleExportImage = (format, exportFull = false) => {
    if (!crop || !KB || (!poseB && !poseLowerB)) return
    const isFull = exportFull || viewMode === 'full'
    const exportCv = document.createElement('canvas')
    exportCv.width = isFull ? photoB.width : crop[2]
    exportCv.height = isFull ? photoB.height : crop[3]

    // Render pure simulation without guide lines or split dividers
    renderSimulationFrame(exportCv, { showSplit: false, showOriginalOnly: false, fullFace: isFull })

    const mime = format === 'png' ? 'image/png' : 'image/jpeg'
    const ext = format === 'png' ? 'png' : 'jpg'
    const quality = format === 'png' ? 1.0 : 0.94

    exportCv.toBlob(
      (blob) => {
        if (!blob) return
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = `VITA3D_${isFull ? 'FullFace' : 'Smile'}_Simulation_${sessionData?.id || 'case'}.${ext}`
        link.click()
        setExportSuccess(`Successfully exported high-resolution ${isFull ? 'full-face' : 'mouth'} ${format.toUpperCase()} image!`)
        setTimeout(() => setExportSuccess(''), 4000)
      },
      mime,
      quality
    )
  }

  // Export Session JSON Document
  const handleExportJSON = () => {
    const doc = {
      project: 'VITA 3D Dental Visualization & Smile Simulation',
      schema_version: 'dental-alignment/1',
      exported_at: new Date().toISOString(),
      case_id: sessionData?.id || 'case',
      disclaimer:
        "Fitted/estimated template simulation from photographs; not a clinical reconstruction of the patient's anatomy.",
      model: hasUpper
        ? {
            id: sessionData?.model_id,
            name: mesh?.name,
            jaw: mesh?.jaw,
            teeth: Object.keys(mesh?.teeth || {}).map(Number)
          }
        : null,
      model_lower: hasLower
        ? {
            id: sessionData?.model_id_lower,
            name: meshLower?.name,
            jaw: meshLower?.jaw,
            teeth: Object.keys(meshLower?.teeth || {}).map(Number)
          }
        : null,
      photo_a_registration: sessionData?.alignment_a || null,
      photo_a_registration_lower: sessionData?.alignment_a_lower || null,
      photo_b_placement: {
        crop,
        fov_deg: fovB,
        opacity: opacityB,
        layer_order: layerOrder,
        delta: deltaB,
        pose: poseB,
        delta_lower: deltaLowerB,
        pose_lower: poseLowerB
      },
      design_versions: sessionData?.versions || []
    }

    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `VITA3D_AlignmentReport_${sessionData?.id || 'case'}.json`
    link.click()
    setExportSuccess('Successfully exported alignment metadata JSON!')
    setTimeout(() => setExportSuccess(''), 4000)
  }

  return (
    <div className="clinical-card">
      <div className="clinical-card-header">
        <div>
          <div className="card-eyebrow">Stage 07 · Consultation Review</div>
          <h2 className="card-title">
            Before / After Smile Comparison &amp; <em>Clinical Export</em>
          </h2>
          <p className="card-description">
            Evaluate the final simulated esthetic outcome against the patient's natural baseline. Export high-resolution simulation imagery and registration metadata.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 4, marginRight: 8, borderRight: '1px solid var(--border-main)', paddingRight: 8 }}>
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'fit' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setViewMode('fit')}
              title="Enlarge mouth view to fill workspace"
            >
              🔍 Fit Mouth
            </button>
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'full' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setViewMode('full')}
              title="View full patient face comparison"
            >
              👤 Full Face
            </button>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${compareMode === 'split' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setCompareMode('split')}
          >
            Split Slider
          </button>
          <button
            type="button"
            className={`btn btn-sm ${compareMode === 'side' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setCompareMode('side')}
          >
            Side by Side
          </button>
          <button
            type="button"
            className={`btn btn-sm ${compareMode === 'toggle' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setCompareMode('toggle')}
          >
            Toggle Mode
          </button>
        </div>
      </div>

      {exportSuccess && (
        <div className="clinical-alert info" style={{ marginBottom: 16 }}>
          <span>✓ {exportSuccess}</span>
        </div>
      )}

      {/* Main Comparison Stage */}
      <div className="viewport-panel" style={{ marginBottom: 20 }}>
        {compareMode === 'split' && crop && (
          <div className="canvas-container" style={{ position: 'relative', cursor: 'ew-resize' }} onPointerDown={handleSplitPointerDown}>
            <div style={{ position: 'relative', display: 'inline-flex', justifyContent: 'center' }}>
              <canvas
                ref={splitCanvasRef}
                width={viewMode === 'full' ? photoB.width : crop[2]}
                height={viewMode === 'full' ? photoB.height : crop[3]}
                className="scaled-fit"
              />
              <div className="split-handle" style={{ left: `${splitPercent}%` }}>
                ⇹
              </div>
            </div>
            <div className="canvas-floating-legend" style={{ pointerEvents: 'none' }}>
              <span>◀ Simulated Smile (After)</span>
              <span style={{ marginLeft: 20 }}>Original Baseline (Before) ▶</span>
            </div>
          </div>
        )}

        {compareMode === 'side' && crop && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, padding: 16, background: '#1C211E', borderRadius: 'var(--radius-md)', justifyItems: 'center' }}>
            <div style={{ textAlign: 'center', width: '100%', maxWidth: 450 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8, fontWeight: 600 }}>Original Baseline (Before)</div>
              <canvas
                ref={sideBeforeRef}
                width={viewMode === 'full' ? photoB.width : crop[2]}
                height={viewMode === 'full' ? photoB.height : crop[3]}
                className="scaled-fit"
                style={{ width: '100%', height: 'auto', borderRadius: 4 }}
              />
            </div>
            <div style={{ textAlign: 'center', width: '100%', maxWidth: 450 }}>
              <div style={{ fontSize: 12, color: 'var(--accent-cyan)', marginBottom: 8, fontWeight: 600 }}>Simulated Esthetic Outcome (After)</div>
              <canvas
                ref={sideAfterRef}
                width={viewMode === 'full' ? photoB.width : crop[2]}
                height={viewMode === 'full' ? photoB.height : crop[3]}
                className="scaled-fit"
                style={{ width: '100%', height: 'auto', borderRadius: 4 }}
              />
            </div>
          </div>
        )}

        {compareMode === 'toggle' && crop && (
          <div className="canvas-container" style={{ flexDirection: 'column' }}>
            <div style={{ padding: 10 }}>
              <button
                type="button"
                className={`btn btn-sm ${toggleState ? 'btn-secondary' : 'btn-primary'}`}
                onClick={() => setToggleState(!toggleState)}
              >
                {toggleState ? 'Currently Showing: ORIGINAL (Click to show Simulation)' : 'Currently Showing: SIMULATED (Click to show Original)'}
              </button>
            </div>
            <canvas
              ref={toggleCanvasRef}
              width={viewMode === 'full' ? photoB.width : crop[2]}
              height={viewMode === 'full' ? photoB.height : crop[3]}
              className="scaled-fit"
            />
          </div>
        )}
      </div>

      {/* Export & Clinical Case Summary Bar */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, alignItems: 'center' }}>
        <div className="control-group">
          <div className="control-group-title">Session Summary</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>Case Reference: <strong>{sessionData?.id || 'CASE-01'}</strong></div>
            <div>
              Selected 3D Model{hasUpper && hasLower ? 's' : ''}:{' '}
              <strong>
                {[
                  hasUpper ? sessionData?.model_id?.replace(/^case:[^/]+\//, '').replace(/^lib:/, '') : null,
                  hasLower ? sessionData?.model_id_lower?.replace(/^case:[^/]+\//, '').replace(/^lib:/, '') : null
                ].filter(Boolean).join(' + ')}
              </strong>
            </div>
            <div>
              Arch Anatomy:{' '}
              <strong>
                {hasUpper && hasLower
                  ? `Dual Arch (${Object.keys(mesh?.teeth || {}).length} upper + ${Object.keys(meshLower?.teeth || {}).length} lower)`
                  : hasLower
                    ? `Mandibular (${Object.keys(meshLower?.teeth || {}).length} teeth)`
                    : `Maxillary (${Object.keys(mesh?.teeth || {}).length} teeth)`}
              </strong>
            </div>
            <div>Simulated Shade: <strong style={{ color: 'var(--accent-cyan)' }}>{globalShade} {VITA_SHADES.find((s) => s.id === globalShade) ? `(${VITA_SHADES.find((s) => s.id === globalShade).name})` : ''}</strong></div>
            <div>Working Versions: <strong>{sessionData?.versions?.length || 1} saved</strong></div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1 }}
              onClick={() => handleExportImage('png', false)}
              disabled={isBusy}
              title="Export high-resolution focused smile simulation"
            >
              Export Focused Smile (PNG)
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1 }}
              onClick={() => handleExportImage('png', true)}
              disabled={isBusy}
              title="Export full patient face with simulated smile"
            >
              Export Full Face (PNG)
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleExportImage('jpeg', false)}
              disabled={isBusy}
            >
              Export JPEG
            </button>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={handleExportJSON}
            disabled={isBusy}
          >
            Export Alignment Metadata &amp; 3D Parameters (JSON)
          </button>
        </div>
      </div>
    </div>
  )
}
