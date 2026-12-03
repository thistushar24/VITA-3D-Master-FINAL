import React, { useEffect, useMemo, useState } from 'react'
import Viewer from '../Viewer.jsx'
import { v1 } from '../api.js'

export default function ModelSelection({
  matchResult,
  matchResultLower,
  selectedModelId,
  selectedModelIdLower,
  selectedMesh,
  selectedMeshLower,
  jawMode = 'both',
  catalogue = [],
  allModels = [],
  onSelectModel,
  onProceedToAlignment,
  isBusy
}) {
  const [activeJawTab, setActiveJawTab] = useState(jawMode === 'lower' ? 'lower' : 'upper') // 'upper' | 'lower'
  const [filterTab, setFilterTab] = useState(jawMode === 'lower' ? 'lower' : 'upper') // 'all' | 'upper' | 'lower' | 'ref'
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTooth, setSelectedTooth] = useState('')
  const [isolatedMesh, setIsolatedMesh] = useState(null)
  const [isIsolatingTooth, setIsIsolatingTooth] = useState(false)
  const [loadingTooth, setLoadingTooth] = useState(false)

  useEffect(() => {
    if (jawMode === 'lower') {
      setActiveJawTab('lower')
      setFilterTab('lower')
    } else if (jawMode === 'upper') {
      setActiveJawTab('upper')
      setFilterTab('upper')
    }
  }, [jawMode])

  const handleSwitchJawTab = (jaw) => {
    setActiveJawTab(jaw)
    setFilterTab(jaw)
    setIsIsolatingTooth(false)
    setIsolatedMesh(null)
  }

  // Unified models list: prefer allModels from /api/models, fallback to catalogue
  const models = useMemo(() => {
    if (allModels && allModels.length > 0) return allModels
    return catalogue.map((m) => ({
      id: m.id.startsWith('lib:') ? m.id : `lib:${m.id}`,
      name: m.id,
      jaw: m.jaw || 'upper',
      dataset: 'demo_library',
      format: 'npz (reference arch)',
      teeth: m.tooth_count || (m.teeth ? m.teeth.length : 0),
      tooth_ids: m.teeth || [],
      patient_id: m.id,
      vertex_count: m.features?.n_vertices,
      triangle_count: m.features?.n_faces,
      classification: m.classification,
      features: m.features,
    }))
  }, [allModels, catalogue])

  const activeModelId = activeJawTab === 'lower' ? selectedModelIdLower : selectedModelId
  const activeMatchResult = activeJawTab === 'lower' ? matchResultLower : matchResult

  const findModelMeta = (id) => {
    if (!id) return null
    return (
      models.find(
        (m) =>
          m.id === id ||
          m.id === `lib:${id}` ||
          m.name === id ||
          m.id.replace('lib:', '') === id.replace('lib:', '')
      ) || null
    )
  }

  const currentModel = useMemo(() => findModelMeta(activeModelId), [models, activeModelId])
  const upperModelMeta = useMemo(() => findModelMeta(selectedModelId), [models, selectedModelId])
  const lowerModelMeta = useMemo(() => findModelMeta(selectedModelIdLower), [models, selectedModelIdLower])

  // Count by category
  const counts = useMemo(() => {
    const c = { all: models.length, upper: 0, lower: 0, ref: 0 }
    models.forEach((m) => {
      if (m.dataset === 'processed_part1_upper') c.upper++
      else if (m.dataset === 'processed_part1_lower') c.lower++
      else c.ref++
    })
    return c
  }, [models])

  // Filtered models
  const filteredModels = useMemo(() => {
    return models.filter((m) => {
      if (filterTab === 'upper') {
        if (m.dataset !== 'processed_part1_upper') return false
      } else if (filterTab === 'lower') {
        if (m.dataset !== 'processed_part1_lower') return false
      } else if (filterTab === 'ref') {
        if (m.dataset === 'processed_part1_upper' || m.dataset === 'processed_part1_lower') return false
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim()
        const matchesName = m.name?.toLowerCase().includes(q)
        const matchesPatient = m.patient_id?.toLowerCase().includes(q)
        const matchesDataset = m.dataset?.toLowerCase().includes(q)
        const matchesTeeth = m.tooth_ids?.some((t) => String(t) === q)
        if (!matchesName && !matchesPatient && !matchesDataset && !matchesTeeth) return false
      }

      return true
    })
  }, [models, filterTab, searchQuery])

  // Reset isolated tooth view when model changes
  useEffect(() => {
    setIsIsolatingTooth(false)
    setIsolatedMesh(null)
    if (currentModel?.tooth_ids?.length > 0) {
      setSelectedTooth(String(currentModel.tooth_ids[0]))
    } else {
      setSelectedTooth('')
    }
  }, [activeModelId, currentModel])

  // Handle tooth isolation toggle
  const toggleIsolateTooth = async () => {
    if (isIsolatingTooth) {
      setIsIsolatingTooth(false)
      setIsolatedMesh(null)
      return
    }

    if (!selectedTooth || !currentModel || !currentModel.id.startsWith('case:')) {
      return
    }

    const parts = currentModel.id.replace('case:', '').split('/')
    if (parts.length !== 2) return

    const [dataset, caseId] = parts
    setLoadingTooth(true)
    try {
      const tm = await v1.caseToothMesh(dataset, caseId, Number(selectedTooth))
      setIsolatedMesh(tm)
      setIsIsolatingTooth(true)
    } catch (e) {
      console.error('Failed to load individual tooth mesh:', e)
    } finally {
      setLoadingTooth(false)
    }
  }

  // Download single tooth OBJ
  const getToothObjUrl = () => {
    if (!currentModel || !currentModel.id.startsWith('case:') || !selectedTooth) return null
    const parts = currentModel.id.replace('case:', '').split('/')
    if (parts.length !== 2) return null
    return v1.toothObjUrl(parts[0], parts[1], Number(selectedTooth))
  }

  const rankedCandidates = (activeMatchResult?.ranked || [])
    .filter((r) => r.final !== undefined)
    .slice(0, 6)

  const viewerMeshes = useMemo(() => {
    if (isIsolatingTooth && isolatedMesh) return [isolatedMesh]
    const list = []
    if (jawMode !== 'lower' && selectedMesh) list.push(selectedMesh)
    if (jawMode !== 'upper' && selectedMeshLower) list.push(selectedMeshLower)
    if (list.length === 0) {
      if (selectedMesh) list.push(selectedMesh)
      if (selectedMeshLower) list.push(selectedMeshLower)
    }
    return list
  }, [isIsolatingTooth, isolatedMesh, selectedMesh, selectedMeshLower, jawMode])

  const canProceed =
    jawMode === 'both'
      ? Boolean(selectedMesh && selectedMeshLower)
      : jawMode === 'lower'
        ? Boolean(selectedMeshLower)
        : Boolean(selectedMesh)

  return (
    <div className="clinical-card">
      <div className="clinical-card-header">
        <div>
          <div className="card-eyebrow">Stage 03 · Template Matching</div>
          <h2 className="card-title">
            3D Dental Model Selection &amp; <em>Dataset Browser</em>
          </h2>
          <p className="card-description">
            Choose from the <strong>189 real scanned per-tooth dental datasets</strong> (39 upper and 150 lower FDI-labelled cases) or the reference library.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {upperModelMeta && jawMode !== 'lower' && (
            <span className="tag-badge cyan">Upper: {upperModelMeta.name}</span>
          )}
          {lowerModelMeta && jawMode !== 'upper' && (
            <span className="tag-badge green">Lower: {lowerModelMeta.name}</span>
          )}
        </div>
      </div>

      <div className="workspace-grid">
        {/* Left Viewport: 3D Model Interactive Inspection */}
        <div className="viewport-panel">
          <div className="viewport-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-main)' }}>
                3D View:{' '}
                <span style={{ color: 'var(--accent-cyan)' }}>
                  {viewerMeshes.length === 2
                    ? `${upperModelMeta?.name || 'Upper'} + ${lowerModelMeta?.name || 'Lower'}`
                    : currentModel?.name || activeModelId || 'None'}
                </span>
              </span>
              {isIsolatingTooth && (
                <span className="tag-badge amber" style={{ fontSize: 10, padding: '2px 6px' }}>
                  Isolated Tooth #{selectedTooth}
                </span>
              )}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Drag = Rotate · Right-drag = Pan · Scroll = Zoom · Click tooth to inspect
            </div>
          </div>

          <div style={{ height: 440, position: 'relative' }}>
            {viewerMeshes.length > 0 ? (
              <Viewer
                meshes={viewerMeshes}
                wireframe={false}
                selected={selectedTooth}
                onSelectTooth={(fdi) => {
                  setSelectedTooth(fdi)
                  const num = Number(fdi)
                  if (num >= 31 && num <= 48 && activeJawTab !== 'lower') setActiveJawTab('lower')
                  else if (num >= 11 && num <= 28 && activeJawTab !== 'upper') setActiveJawTab('upper')
                }}
                showControls={true}
              />
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)' }}>
                {loadingTooth ? 'Loading individual tooth mesh…' : 'Loading 3D dental model mesh…'}
              </div>
            )}
          </div>

          {/* Real Dataset Metadata & Per-Tooth FDI Bar */}
          <div style={{ padding: '12px 14px', background: 'var(--bg-card)', borderTop: '1px solid var(--border-main)' }}>
            {currentModel ? (
              <div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, fontSize: 11, marginBottom: 10 }}>
                  <div>
                    <span style={{ color: 'var(--text-dim)', display: 'block' }}>DATASET SOURCE</span>
                    <strong style={{ color: 'var(--text-main)' }}>{currentModel.dataset}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-dim)', display: 'block' }}>JAW &amp; TEETH</span>
                    <strong style={{ color: 'var(--text-main)' }}>
                      {currentModel.jaw === 'upper' ? 'Maxillary (Upper)' : 'Mandibular (Lower)'} · {currentModel.teeth} teeth
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-dim)', display: 'block' }}>TRIANGLES / VERTS</span>
                    <strong style={{ color: 'var(--text-main)' }}>
                      {currentModel.triangle_count ? currentModel.triangle_count.toLocaleString() : '—'} /{' '}
                      {currentModel.vertex_count ? currentModel.vertex_count.toLocaleString() : '—'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-dim)', display: 'block' }}>PATIENT / CASE ID</span>
                    <strong style={{ color: 'var(--accent-cyan)' }}>{currentModel.patient_id || currentModel.name}</strong>
                  </div>
                </div>

                {/* FDI Teeth Chips */}
                {currentModel.tooth_ids && currentModel.tooth_ids.length > 0 && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                        {activeJawTab === 'lower' ? 'Lower' : 'Upper'} FDI Teeth (click to inspect/highlight):
                      </span>
                      {currentModel.id.startsWith('case:') && selectedTooth && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className={`btn btn-sm ${isIsolatingTooth ? 'btn-primary' : 'btn-outline'}`}
                            style={{ padding: '2px 8px', fontSize: 10 }}
                            onClick={toggleIsolateTooth}
                            disabled={loadingTooth}
                          >
                            {isIsolatingTooth ? '← View Full Arch' : `Isolate Tooth #${selectedTooth}`}
                          </button>
                          {getToothObjUrl() && (
                            <a
                              href={getToothObjUrl()}
                              download={`${currentModel.name}_tooth_${selectedTooth}.obj`}
                              className="btn btn-sm btn-outline"
                              style={{ padding: '2px 8px', fontSize: 10, textDecoration: 'none' }}
                              title="Download actual individual tooth OBJ file"
                            >
                              Download #{selectedTooth} .OBJ
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {currentModel.tooth_ids.map((fdi) => {
                        const isCur = String(fdi) === String(selectedTooth)
                        return (
                          <button
                            key={fdi}
                            type="button"
                            className={`tooth-chip ${isCur ? 'selected' : ''}`}
                            style={{ minWidth: 28, height: 26, fontSize: 11 }}
                            onClick={() => {
                              setSelectedTooth(String(fdi))
                              if (isIsolatingTooth) {
                                setIsIsolatingTooth(false)
                                setIsolatedMesh(null)
                              }
                            }}
                          >
                            {fdi}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>No {activeJawTab} model selected yet</div>
            )}
          </div>
        </div>

        {/* Right Panel: Dataset Browser & Match Ranking */}
        <div className="controls-panel">
          {/* Active Arch Slot Switcher */}
          <div className="control-group">
            <div className="control-group-title">
              <span>Target Arch Slot</span>
            </div>
            <div className="shade-scope-toggle">
              <button
                type="button"
                className={`shade-scope-btn ${activeJawTab === 'upper' ? 'active' : ''}`}
                onClick={() => handleSwitchJawTab('upper')}
                disabled={jawMode === 'lower'}
              >
                Upper Arch {upperModelMeta ? `(${upperModelMeta.name})` : ''}
              </button>
              <button
                type="button"
                className={`shade-scope-btn ${activeJawTab === 'lower' ? 'active' : ''}`}
                onClick={() => handleSwitchJawTab('lower')}
                disabled={jawMode === 'upper'}
              >
                Lower Arch {lowerModelMeta ? `(${lowerModelMeta.name})` : ''}
              </button>
            </div>
          </div>

          {/* Algorithmic Match Report if available */}
          {rankedCandidates.length > 0 && (
            <div className="control-group">
              <div className="control-group-title">
                {activeJawTab === 'lower' ? 'Lower Arch' : 'Upper Arch'} Ranking (Top Candidates)
              </div>
              <div className="ranking-table-wrap">
                <table className="clinical-table">
                  <thead>
                    <tr>
                      <th>Candidate</th>
                      <th>Score</th>
                      <th>IoU</th>
                      <th>Canine Err</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankedCandidates.map((cand) => {
                      const isCur = activeModelId?.includes(cand.id)
                      const isReal = cand.id?.includes('processed_part1') || cand.dataset?.includes('processed_part1')
                      return (
                        <tr
                          key={cand.id}
                          className={isCur ? 'selected' : ''}
                          style={{ cursor: 'pointer' }}
                          onClick={() => onSelectModel(cand.id, activeJawTab)}
                          title="Click to select this candidate"
                        >
                          <td>
                            <strong>{cand.name || cand.id.replace(/^case:[^/]+\//, '').replace(/^lib:/, '')}</strong>
                            {isCur && <span style={{ marginLeft: 4, color: 'var(--accent-cyan)' }}>★</span>}
                            {isReal ? (
                              <span style={{ fontSize: 9, color: 'var(--accent-green)', marginLeft: 6, display: 'inline-block' }}>REAL</span>
                            ) : (
                              <span style={{ fontSize: 9, color: 'var(--accent-cyan)', marginLeft: 6, display: 'inline-block' }}>REF</span>
                            )}
                          </td>
                          <td>{(cand.final * 100).toFixed(1)}%</td>
                          <td>{(cand.fit_iou * 100).toFixed(1)}%</td>
                          <td>{cand.canine_rmse_px?.toFixed(0)} px</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Dataset Browser Filter Tabs */}
          <div className="control-group">
            <div className="control-group-title">
              <span>Browse Real Dental Datasets ({activeJawTab === 'lower' ? 'Assign to Lower' : 'Assign to Upper'})</span>
            </div>

            {/* Filter Tabs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, marginBottom: 8 }}>
              <button
                type="button"
                className={`btn btn-sm ${filterTab === 'all' ? 'btn-primary' : 'btn-outline'}`}
                style={{ padding: '4px 2px', fontSize: 10, textAlign: 'center' }}
                onClick={() => setFilterTab('all')}
              >
                All ({counts.all})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${filterTab === 'upper' ? 'btn-primary' : 'btn-outline'}`}
                style={{ padding: '4px 2px', fontSize: 10, textAlign: 'center' }}
                onClick={() => setFilterTab('upper')}
              >
                Upper ({counts.upper})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${filterTab === 'lower' ? 'btn-primary' : 'btn-outline'}`}
                style={{ padding: '4px 2px', fontSize: 10, textAlign: 'center' }}
                onClick={() => setFilterTab('lower')}
              >
                Lower ({counts.lower})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${filterTab === 'ref' ? 'btn-primary' : 'btn-outline'}`}
                style={{ padding: '4px 2px', fontSize: 10, textAlign: 'center' }}
                onClick={() => setFilterTab('ref')}
              >
                Ref ({counts.ref})
              </button>
            </div>

            {/* Search Input */}
            <div style={{ marginBottom: 8 }}>
              <input
                type="text"
                className="form-control"
                placeholder="Search by case ID or patient..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ fontSize: 11, padding: '4px 8px' }}
              />
            </div>

            {/* Select Dropdown */}
            <select
              className="form-select"
              value={activeModelId || ''}
              onChange={(e) => onSelectModel(e.target.value, activeJawTab)}
              disabled={isBusy}
              style={{ marginBottom: 10 }}
            >
              {filteredModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} — {m.dataset === 'processed_part1_upper' ? 'Real Upper Scan' : m.dataset === 'processed_part1_lower' ? 'Real Lower Scan' : 'Ref Model'} ({m.teeth} teeth)
                </option>
              ))}
            </select>

            {/* Quick-pick list (scrollable list of real cases) */}
            <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border-main)', borderRadius: 6, background: 'var(--bg-main)' }}>
              {filteredModels.slice(0, 50).map((m) => {
                const isCur = m.id === activeModelId || m.name === activeModelId || m.id === `lib:${activeModelId}`
                return (
                  <div
                    key={m.id}
                    onClick={() => onSelectModel(m.id, activeJawTab)}
                    style={{
                      padding: '6px 10px',
                      cursor: 'pointer',
                      borderBottom: '1px solid var(--border-dim)',
                      background: isCur ? 'rgba(63, 98, 81, 0.12)' : 'transparent',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 11,
                    }}
                  >
                    <div>
                      <strong style={{ color: isCur ? 'var(--accent-cyan)' : 'var(--text-main)' }}>{m.name}</strong>
                      <span style={{ color: 'var(--text-dim)', marginLeft: 6, fontSize: 10 }}>
                        {m.dataset === 'processed_part1_upper' ? 'Upper Scan' : m.dataset === 'processed_part1_lower' ? 'Lower Scan' : 'Reference'}
                      </span>
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                      {m.teeth} teeth · {m.triangle_count ? `${Math.round(m.triangle_count / 1000)}k faces` : 'npz'}
                    </div>
                  </div>
                )
              })}
              {filteredModels.length > 50 && (
                <div style={{ padding: '6px 10px', fontSize: 10, color: 'var(--text-dim)', textAlign: 'center' }}>
                  Showing 50 of {filteredModels.length} models. Use search to filter.
                </div>
              )}
            </div>
          </div>

          <div style={{ marginTop: 'auto', paddingTop: 12 }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={onProceedToAlignment}
              disabled={isBusy || !canProceed}
            >
              Confirm 3D Model{jawMode === 'both' ? 's' : ''} &amp; Proceed to Alignment →
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
