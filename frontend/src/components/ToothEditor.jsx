import React, { useEffect, useMemo, useState } from 'react'
import Viewer from '../Viewer.jsx'
import { applyToothOffsets } from '../geom.js'
import { VITA_SHADES, DEFAULT_SHADE } from '../shades.js'

const TOOTH_NAMES = {
  18: 'Maxillary Right 3rd Molar',
  17: 'Maxillary Right 2nd Molar',
  16: 'Maxillary Right 1st Molar',
  15: 'Maxillary Right 2nd Premolar',
  14: 'Maxillary Right 1st Premolar',
  13: 'Maxillary Right Canine',
  12: 'Maxillary Right Lateral Incisor',
  11: 'Maxillary Right Central Incisor',
  21: 'Maxillary Left Central Incisor',
  22: 'Maxillary Left Lateral Incisor',
  23: 'Maxillary Left Canine',
  24: 'Maxillary Left 1st Premolar',
  25: 'Maxillary Left 2nd Premolar',
  26: 'Maxillary Left 1st Molar',
  27: 'Maxillary Left 2nd Molar',
  28: 'Maxillary Left 3rd Molar',
  48: 'Mandibular Right 3rd Molar',
  47: 'Mandibular Right 2nd Molar',
  46: 'Mandibular Right 1st Molar',
  45: 'Mandibular Right 2nd Premolar',
  44: 'Mandibular Right 1st Premolar',
  43: 'Mandibular Right Canine',
  42: 'Mandibular Right Lateral Incisor',
  41: 'Mandibular Right Central Incisor',
  31: 'Mandibular Left Central Incisor',
  32: 'Mandibular Left Lateral Incisor',
  33: 'Mandibular Left Canine',
  34: 'Mandibular Left 1st Premolar',
  35: 'Mandibular Left 2nd Premolar',
  36: 'Mandibular Left 1st Molar',
  37: 'Mandibular Left 2nd Molar',
  38: 'Mandibular Left 3rd Molar',
}

export default function ToothEditor({
  mesh,
  meshLower,
  offsets,
  onChangeOffsets,
  versions,
  onSaveVersion,
  onRestoreVersion,
  onProceedToPhotoB,
  photoB,
  onUploadPhotoB,
  isBusy,
  globalShade = 'BL2',
  onChangeGlobalShade,
  globalShadeLower = 'BL2',
  onChangeGlobalShadeLower,
  toothShades = {},
  onChangeToothShades
}) {
  const [shadeScope, setShadeScope] = useState('all') // 'all' | 'upper' | 'lower' | 'single'
  const [shadeCategory, setShadeCategory] = useState('Bleach') // 'Bleach' | 'Classical' | '3D-Master'
  const availableTeeth = useMemo(() => {
    const up = mesh?.teeth ? Object.keys(mesh.teeth).map(Number) : []
    const lo = meshLower?.teeth ? Object.keys(meshLower.teeth).map(Number) : []
    return Array.from(new Set([...up, ...lo])).sort((a, b) => a - b)
  }, [mesh, meshLower])
  const [selectedTooth, setSelectedTooth] = useState('11')
  const [versionNote, setVersionNote] = useState('')
  const [jawVisibility, setJawVisibility] = useState('both') // 'both' | 'upper' | 'lower'

  useEffect(() => {
    if (availableTeeth.length > 0 && !availableTeeth.includes(Number(selectedTooth))) {
      setSelectedTooth(String(availableTeeth[0]))
    }
  }, [availableTeeth, selectedTooth])

  const V0 = useMemo(() => (mesh ? Float32Array.from(mesh.vertices) : null), [mesh])
  const V0Lower = useMemo(() => (meshLower ? Float32Array.from(meshLower.vertices) : null), [meshLower])

  const Vedit = useMemo(() => {
    if (!mesh || !V0) return null
    return applyToothOffsets(V0, mesh.faces, mesh.face_tooth, mesh.teeth, offsets)
  }, [mesh, V0, offsets])

  const VeditLower = useMemo(() => {
    if (!meshLower || !V0Lower) return null
    return applyToothOffsets(V0Lower, meshLower.faces, meshLower.face_tooth, meshLower.teeth, offsets)
  }, [meshLower, V0Lower, offsets])

  const viewMeshes = useMemo(() => {
    const out = []
    if (mesh && Vedit && jawVisibility !== 'lower') {
      out.push({ ...mesh, vertices: Array.from(Vedit) })
    }
    if (meshLower && VeditLower && jawVisibility !== 'upper') {
      out.push({ ...meshLower, vertices: Array.from(VeditLower) })
    }
    if (out.length === 0) {
      if (mesh && Vedit) out.push({ ...mesh, vertices: Array.from(Vedit) })
      if (meshLower && VeditLower) out.push({ ...meshLower, vertices: Array.from(VeditLower) })
    }
    return out
  }, [mesh, Vedit, meshLower, VeditLower, jawVisibility])

  // Tooth modification handlers
  const currentToothOffset = offsets[selectedTooth] || { t: [0, 0, 0], r: [0, 0, 0] }

  const updateCurrentTooth = (kind, axis, value) => {
    const cur = offsets[selectedTooth] || { t: [0, 0, 0], r: [0, 0, 0] }
    const updated = { t: [...cur.t], r: [...cur.r] }
    updated[kind][axis] = value
    onChangeOffsets({ ...offsets, [selectedTooth]: updated })
  }

  const resetCurrentTooth = () => {
    const next = { ...offsets }
    delete next[selectedTooth]
    onChangeOffsets(next)
  }

  const resetAllTeeth = () => {
    onChangeOffsets({})
  }

  const handleSaveVersion = () => {
    onSaveVersion(versionNote || `Tooth adjustment (${Object.keys(offsets).length} teeth)`)
    setVersionNote('')
  }

  const quad1 = availableTeeth.filter((t) => t >= 11 && t <= 18).sort((a, b) => b - a) // 18 down to 11
  const quad2 = availableTeeth.filter((t) => t >= 21 && t <= 28).sort((a, b) => a - b) // 21 up to 28
  const quad4 = availableTeeth.filter((t) => t >= 41 && t <= 48).sort((a, b) => b - a) // 48 down to 41
  const quad3 = availableTeeth.filter((t) => t >= 31 && t <= 38).sort((a, b) => a - b) // 31 up to 38
  const hasUpper = quad1.length > 0 || quad2.length > 0
  const hasLower = quad4.length > 0 || quad3.length > 0

  return (
    <div className="clinical-card">
      <div className="clinical-card-header">
        <div>
          <div className="card-eyebrow">Stage 05 · Esthetic Sculpting &amp; Shade</div>
          <h2 className="card-title">
            3D Working Model &amp; <em>Individual Tooth Esthetics</em>
          </h2>
          <p className="card-description">
            Interact with the working copy of the 3D dental arch. Click teeth in the 3D viewer or use the FDI selector to perform individual 6-DOF adjustments and capture design versions.
          </p>
        </div>
        <div>
          <span className="tag-badge cyan">
            Edited Teeth: {Object.keys(offsets).length}
          </span>
        </div>
      </div>

      <div className="workspace-grid">
        {/* Left Viewport: Interactive 3D Editor */}
        <div className="viewport-panel">
          <div className="viewport-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-main)' }}>
                Active Tooth:
              </span>
              <span style={{ color: 'var(--accent-amber)', fontWeight: 700, fontFamily: 'monospace' }}>
                FDI #{selectedTooth}
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                ({TOOTH_NAMES[selectedTooth] || 'Dental Element'})
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {hasUpper && hasLower && (
                <div className="shade-scope-toggle" style={{ padding: 2 }}>
                  {[
                    { id: 'both', label: 'Both' },
                    { id: 'upper', label: 'Upper' },
                    { id: 'lower', label: 'Lower' }
                  ].map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      className={`shade-scope-btn ${jawVisibility === v.id ? 'active' : ''}`}
                      style={{ fontSize: 10, padding: '2px 8px' }}
                      onClick={() => setJawVisibility(v.id)}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              )}
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Click tooth on 3D mesh to select
              </div>
            </div>
          </div>

          <div style={{ height: 480, position: 'relative' }}>
            <Viewer
              meshes={viewMeshes}
              wireframe={false}
              selected={selectedTooth}
              onSelectTooth={(fdi) => setSelectedTooth(fdi)}
              showControls={true}
              toothShades={toothShades}
              globalShade={VITA_SHADES.find((s) => s.id === globalShade)?.hex || globalShade || '#F5F2EA'}
              globalShadeLower={VITA_SHADES.find((s) => s.id === (globalShadeLower || globalShade))?.hex || globalShadeLower || globalShade || '#F5F2EA'}
            />
          </div>

          {/* FDI Dental Arch Selector */}
          <div style={{ padding: '12px 14px', background: 'var(--bg-card)', borderTop: '1px solid var(--border-main)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: 8, textAlign: 'center' }}>
              {hasUpper && hasLower ? 'Dual Arch FDI Selector' : hasLower ? 'Mandibular Arch FDI Selector' : 'Maxillary Arch FDI Selector'} (Patient Right | Patient Left)
            </div>
            <div className="dental-arch-selector" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {hasUpper && (
                <div className="quadrant-row">
                  <span style={{ fontSize: 10, color: 'var(--text-dim)', alignSelf: 'center', marginRight: 4 }}>Q1 (R)</span>
                  {quad1.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tooth-chip ${String(t) === String(selectedTooth) ? 'selected' : ''}`}
                      onClick={() => setSelectedTooth(String(t))}
                      title={TOOTH_NAMES[t]}
                    >
                      {t}
                    </button>
                  ))}
                  <span style={{ width: 1, height: 24, background: 'var(--border-main)', margin: '0 6px' }}></span>
                  {quad2.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tooth-chip ${String(t) === String(selectedTooth) ? 'selected' : ''}`}
                      onClick={() => setSelectedTooth(String(t))}
                      title={TOOTH_NAMES[t]}
                    >
                      {t}
                    </button>
                  ))}
                  <span style={{ fontSize: 10, color: 'var(--text-dim)', alignSelf: 'center', marginLeft: 4 }}>Q2 (L)</span>
                </div>
              )}
              {hasLower && (
                <div className="quadrant-row">
                  <span style={{ fontSize: 10, color: 'var(--text-dim)', alignSelf: 'center', marginRight: 4 }}>Q4 (R)</span>
                  {quad4.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tooth-chip ${String(t) === String(selectedTooth) ? 'selected' : ''}`}
                      onClick={() => setSelectedTooth(String(t))}
                      title={TOOTH_NAMES[t]}
                    >
                      {t}
                    </button>
                  ))}
                  <span style={{ width: 1, height: 24, background: 'var(--border-main)', margin: '0 6px' }}></span>
                  {quad3.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tooth-chip ${String(t) === String(selectedTooth) ? 'selected' : ''}`}
                      onClick={() => setSelectedTooth(String(t))}
                      title={TOOTH_NAMES[t]}
                    >
                      {t}
                    </button>
                  ))}
                  <span style={{ fontSize: 10, color: 'var(--text-dim)', alignSelf: 'center', marginLeft: 4 }}>Q3 (L)</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Controls Panel: Tooth Translation, Rotation & Versions */}
        <div className="controls-panel">
          {/* VITA Tooth Shade & Whitening Studio */}
          <div className="control-group">
            <div className="control-group-title">
              <span>VITA Shade &amp; Whitening Studio</span>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                style={{ padding: '2px 6px', fontSize: 11 }}
                onClick={() => {
                  onChangeGlobalShade?.('BL2')
                  onChangeGlobalShadeLower?.('BL2')
                  onChangeToothShades?.({})
                }}
                title="Reset all teeth to natural white"
              >
                Reset Shades
              </button>
            </div>

            {/* Scope Selector: Full Arch / Upper / Lower / Individual Tooth */}
            <div className="shade-scope-toggle" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className={`shade-scope-btn ${shadeScope === 'all' ? 'active' : ''}`}
                onClick={() => setShadeScope('all')}
              >
                All Teeth
              </button>
              {hasUpper && hasLower && (
                <>
                  <button
                    type="button"
                    className={`shade-scope-btn ${shadeScope === 'upper' ? 'active' : ''}`}
                    onClick={() => setShadeScope('upper')}
                  >
                    Upper
                  </button>
                  <button
                    type="button"
                    className={`shade-scope-btn ${shadeScope === 'lower' ? 'active' : ''}`}
                    onClick={() => setShadeScope('lower')}
                  >
                    Lower
                  </button>
                </>
              )}
              <button
                type="button"
                className={`shade-scope-btn ${shadeScope === 'single' ? 'active' : ''}`}
                onClick={() => setShadeScope('single')}
              >
                #{selectedTooth} {toothShades[selectedTooth] ? '●' : ''}
              </button>
            </div>

            {/* Category Tabs: Bleach / Classical / 3D-Master */}
            <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
              {['Bleach', 'Classical', '3D-Master'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`btn btn-sm ${shadeCategory === cat ? 'btn-secondary' : 'btn-outline'}`}
                  style={{ flex: 1, fontSize: 11, padding: '3px 6px' }}
                  onClick={() => setShadeCategory(cat)}
                >
                  {cat === 'Bleach' ? 'Whitening' : cat === '3D-Master' ? 'VITA 3D' : 'Classical'}
                </button>
              ))}
            </div>

            {/* Preset Color Swatches */}
            <div className="shade-chips-grid" style={{ marginBottom: 10 }}>
              {VITA_SHADES.filter((s) => s.category === shadeCategory).map((s) => {
                const isCurrent =
                  shadeScope === 'all'
                    ? globalShade === s.id || globalShade === s.hex
                    : shadeScope === 'upper'
                      ? globalShade === s.id || globalShade === s.hex
                      : shadeScope === 'lower'
                        ? (globalShadeLower || globalShade) === s.id || (globalShadeLower || globalShade) === s.hex
                        : toothShades[selectedTooth] === s.hex
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`shade-chip ${isCurrent ? 'active' : ''}`}
                    onClick={() => {
                      if (shadeScope === 'all') {
                        onChangeGlobalShade?.(s.id)
                        onChangeGlobalShadeLower?.(s.id)
                      } else if (shadeScope === 'upper') {
                        onChangeGlobalShade?.(s.id)
                      } else if (shadeScope === 'lower') {
                        onChangeGlobalShadeLower?.(s.id)
                      } else {
                        onChangeToothShades?.({
                          ...toothShades,
                          [selectedTooth]: s.hex
                        })
                      }
                    }}
                    title={s.name}
                  >
                    <span className="shade-swatch" style={{ backgroundColor: s.hex }} />
                    <span>{s.id}</span>
                  </button>
                )
              })}
            </div>

            {/* Custom Color & Active Info */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, background: 'var(--bg-hover)', padding: '6px 10px', borderRadius: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: 'var(--text-muted)' }}>Custom / Hex:</span>
                <input
                  type="color"
                  value={
                    (shadeScope === 'single' ? toothShades[selectedTooth] : null) ||
                    VITA_SHADES.find((s) => s.id === (shadeScope === 'lower' ? (globalShadeLower || globalShade) : globalShade))?.hex ||
                    ((shadeScope === 'lower' ? (globalShadeLower || globalShade) : globalShade)?.startsWith('#')
                      ? (shadeScope === 'lower' ? (globalShadeLower || globalShade) : globalShade)
                      : '#F5F2EA')
                  }
                  onChange={(e) => {
                    if (shadeScope === 'all') {
                      onChangeGlobalShade?.(e.target.value)
                      onChangeGlobalShadeLower?.(e.target.value)
                    } else if (shadeScope === 'upper') {
                      onChangeGlobalShade?.(e.target.value)
                    } else if (shadeScope === 'lower') {
                      onChangeGlobalShadeLower?.(e.target.value)
                    } else {
                      onChangeToothShades?.({
                        ...toothShades,
                        [selectedTooth]: e.target.value
                      })
                    }
                  }}
                  style={{ width: 22, height: 22, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                />
              </div>
              <span style={{ fontFamily: 'monospace', color: 'var(--accent-cyan)', fontWeight: 600 }}>
                {shadeScope === 'single'
                  ? (toothShades[selectedTooth] ? `Custom #${selectedTooth}` : `Default (${Number(selectedTooth) >= 31 ? (globalShadeLower || globalShade) : globalShade})`)
                  : shadeScope === 'lower'
                    ? `Lower: ${globalShadeLower || globalShade}`
                    : shadeScope === 'upper'
                      ? `Upper: ${globalShade}`
                      : `Arch: ${globalShade}`}
              </span>
            </div>
          </div>

          {/* Per-Tooth Transformation */}
          <div className="control-group">
            <div className="control-group-title">
              <span>Tooth #{selectedTooth} Position (mm)</span>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                style={{ padding: '2px 6px', fontSize: 11 }}
                onClick={resetCurrentTooth}
                title="Reset this tooth to arch baseline"
              >
                Reset #{selectedTooth}
              </button>
            </div>

            {['X (Mesial/Distal)', 'Y (Intrusion/Extrusion)', 'Z (Facial/Lingual)'].map((label, idx) => (
              <div key={label} className="slider-row">
                <span className="slider-label">{label.split(' ')[0]}</span>
                <div className="slider-input-wrap">
                  <input
                    type="range"
                    min="-4.0"
                    max="4.0"
                    step="0.05"
                    value={currentToothOffset.t[idx]}
                    onChange={(e) => updateCurrentTooth('t', idx, +e.target.value)}
                    className="slider-track"
                  />
                </div>
                <span className="slider-val">{currentToothOffset.t[idx].toFixed(2)} mm</span>
              </div>
            ))}
          </div>

          <div className="control-group">
            <div className="control-group-title">
              <span>Tooth #{selectedTooth} Rotation (deg)</span>
            </div>

            {['Pitch (Torque)', 'Yaw (Angulation)', 'Roll (Rotation)'].map((label, idx) => (
              <div key={label} className="slider-row">
                <span className="slider-label">{label.split(' ')[0]}</span>
                <div className="slider-input-wrap">
                  <input
                    type="range"
                    min="-25"
                    max="25"
                    step="0.5"
                    value={currentToothOffset.r[idx]}
                    onChange={(e) => updateCurrentTooth('r', idx, +e.target.value)}
                    className="slider-track"
                  />
                </div>
                <span className="slider-val">{currentToothOffset.r[idx].toFixed(1)}°</span>
              </div>
            ))}

            <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={resetAllTeeth}
                disabled={Object.keys(offsets).length === 0}
              >
                Reset All Tooth Offsets
              </button>
            </div>
          </div>

          {/* Design Version Management */}
          <div className="control-group">
            <div className="control-group-title">
              <span>Design Version History</span>
            </div>

            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              <input
                type="text"
                placeholder="Optional version note…"
                className="form-input"
                value={versionNote}
                onChange={(e) => setVersionNote(e.target.value)}
                style={{ flex: 1, fontSize: 12 }}
              />
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleSaveVersion}
                disabled={isBusy}
              >
                Save Version
              </button>
            </div>

            <div className="ranking-table-wrap" style={{ maxHeight: 150, overflowY: 'auto' }}>
              <table className="clinical-table">
                <thead>
                  <tr>
                    <th>Version</th>
                    <th>Note</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(versions || []).map((v) => (
                    <tr key={v.n}>
                      <td><strong>v{v.n}</strong></td>
                      <td style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {v.note || `${Object.keys(v.tooth_offsets || {}).length} edits`}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          style={{ padding: '2px 6px', fontSize: 10 }}
                          onClick={() => onRestoreVersion(v.n)}
                          disabled={isBusy}
                        >
                          Restore
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Action to proceed to Photo B */}
          <div style={{ marginTop: 'auto' }}>
            {photoB ? (
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                onClick={onProceedToPhotoB}
                disabled={isBusy}
              >
                Apply Model to Photo B Smile Simulation →
              </button>
            ) : (
              <div style={{ background: 'var(--bg-card-subtle)', padding: 12, borderRadius: 8, border: '1px solid var(--border-main)', textAlign: 'center' }}>
                <div style={{ fontSize: 12, color: 'var(--accent-amber)', marginBottom: 8 }}>
                  Photo B (Natural Smile) has not been uploaded yet.
                </div>
                <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                  Upload Photo B Now
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg"
                    style={{ display: 'none' }}
                    onChange={(e) => e.target.files?.[0] && onUploadPhotoB(e.target.files[0])}
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
