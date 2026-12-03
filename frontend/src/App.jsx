import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Header from './components/Header.jsx'
import Stepper from './components/Stepper.jsx'
import CaseUpload from './components/CaseUpload.jsx'
import DetectionAnalysis from './components/DetectionAnalysis.jsx'
import ModelSelection from './components/ModelSelection.jsx'
import AlignmentView from './components/AlignmentView.jsx'
import ToothEditor from './components/ToothEditor.jsx'
import SmileSimulation from './components/SmileSimulation.jsx'
import ComparisonExport from './components/ComparisonExport.jsx'

import {
  applyToothOffsets,
  composePose,
  poseFromJson,
  poseToJson
} from './geom.js'
import { v1 } from './api.js'

const STAGES = [
  { id: 'upload', title: '1. Case & Photos', desc: 'Case setup and photo intake' },
  { id: 'analysis', title: '2. Dental Analysis', desc: 'Computer vision tooth detections' },
  { id: 'match', title: '3. 3D Model Selection', desc: 'Algorithmic arch matching' },
  { id: 'align_a', title: '4. Photo A Alignment', desc: '2D–3D registration & alignment' },
  { id: 'edit_3d', title: '5. Tooth Esthetics', desc: 'Individual tooth 3D modifications' },
  { id: 'sim_b', title: '6. Smile Simulation', desc: 'Independent Photo B positioning' },
  { id: 'compare', title: '7. Compare & Export', desc: 'Before/after evaluation & export' },
]

const ZERO_DELTA = () => ({ rot: [0, 0, 0], t: [0, 0, 0], scale: 1 })
const generateCaseId = () => 'CASE-' + Math.random().toString(36).substring(2, 7).toUpperCase()

export default function App() {
  const [currentStage, setCurrentStage] = useState(0)
  const [completedStages, setCompletedStages] = useState([])
  const [caseId, setCaseId] = useState(generateCaseId())
  const [backendStatus, setBackendStatus] = useState('connecting')
  const [errorMessage, setErrorMessage] = useState('')
  const [busyLabel, setBusyLabel] = useState('')

  // Photos
  const [photoA, setPhotoA] = useState(null)
  const [photoB, setPhotoB] = useState(null)
  const demoCaninesRef = useRef(null)

  // Backend session & catalogue
  const [session, setSession] = useState(null)
  const [catalogue, setCatalogue] = useState([])
  const [allModels, setAllModels] = useState([])
  const [jawMode, setJawMode] = useState('both') // 'both' | 'upper' | 'lower'
  const [registration, setRegistration] = useState(null)
  const [registrationLower, setRegistrationLower] = useState(null)
  const [mesh, setMesh] = useState(null)
  const [meshLower, setMeshLower] = useState(null)

  // Stage 2: Analysis parameters
  const [fovA, setFovA] = useState(40)

  // Stage 4: Alignment on Photo A parameters
  const [deltaA, setDeltaA] = useState(ZERO_DELTA())
  const [deltaLowerA, setDeltaLowerA] = useState(ZERO_DELTA())
  const [historyA, setHistoryA] = useState({ past: [], future: [] })
  const [historyLowerA, setHistoryLowerA] = useState({ past: [], future: [] })

  // Stage 5: Tooth editing & VITA Shade parameters
  const [offsets, setOffsets] = useState({})
  const [globalShade, setGlobalShade] = useState('BL2')
  const [globalShadeLower, setGlobalShadeLower] = useState('BL2')
  const [toothShades, setToothShades] = useState({})

  // Stage 6: Photo B Simulation parameters
  const [cropB, setCropB] = useState(null)
  const [isCroppingB, setIsCroppingB] = useState(true)
  const [fovB, setFovB] = useState(45)
  const [deltaB, setDeltaB] = useState(ZERO_DELTA())
  const [deltaLowerB, setDeltaLowerB] = useState(ZERO_DELTA())
  const [opacityB, setOpacityB] = useState(0.9)
  const [layerOrderB, setLayerOrderB] = useState('over')
  const [maskPolygonsB, setMaskPolygonsB] = useState([])

  // Async guard helper
  const guard = useCallback(async (label, fn) => {
    setErrorMessage('')
    setBusyLabel(label)
    try {
      return await fn()
    } catch (e) {
      setErrorMessage(e.message || String(e))
      return null
    } finally {
      setBusyLabel('')
    }
  }, [])

  // Check health and load 3D model catalogue
  useEffect(() => {
    v1.health()
      .then(() => setBackendStatus('connected'))
      .catch(() => setBackendStatus('error'))

    v1.catalogue()
      .then((res) => setCatalogue(res.models || []))
      .catch((e) => setErrorMessage(`Dental model catalogue unreachable: ${e.message}`))

    v1.models()
      .then((res) => setAllModels(res.models || []))
      .catch((e) => console.warn(`Models list unreachable: ${e.message}`))
  }, [])

  // Mark completed stage helper
  const completeStage = (stageIdx) => {
    setCompletedStages((prev) => (prev.includes(stageIdx) ? prev : [...prev, stageIdx]))
  }

  // Reset entire case
  const handleNewCase = () => {
    setCaseId(generateCaseId())
    setCurrentStage(0)
    setCompletedStages([])
    setPhotoA(null)
    setPhotoB(null)
    demoCaninesRef.current = null
    setJawMode('both')
    setSession(null)
    setRegistration(null)
    setRegistrationLower(null)
    setMesh(null)
    setMeshLower(null)
    setDeltaA(ZERO_DELTA())
    setDeltaLowerA(ZERO_DELTA())
    setHistoryA({ past: [], future: [] })
    setHistoryLowerA({ past: [], future: [] })
    setOffsets({})
    setGlobalShade('BL2')
    setGlobalShadeLower('BL2')
    setToothShades({})
    setCropB(null)
    setIsCroppingB(true)
    setDeltaB(ZERO_DELTA())
    setDeltaLowerB(ZERO_DELTA())
    setMaskPolygonsB([])
    setErrorMessage('')
  }

  // Upload handler for Photo A or Photo B
  const handleUploadPhoto = (role) => (file) => {
    if (!file) return
    guard('Uploading photograph…', async () => {
      const res = await v1.uploadImage(file, role)
      const photoObj = {
        ...res,
        url: URL.createObjectURL(res.blob || file)
      }
      if (role === 'A') {
        setPhotoA(photoObj)
        demoCaninesRef.current = null
        setJawMode('both')
        setSession(null)
        setRegistration(null)
        setRegistrationLower(null)
        setMesh(null)
        setMeshLower(null)
      } else {
        setPhotoB(photoObj)
      }
    })
  }

  // Remove photo handler
  const handleRemovePhoto = (role) => {
    if (role === 'A') {
      setPhotoA(null)
      setSession(null)
      setRegistration(null)
      setRegistrationLower(null)
      setMesh(null)
      setMeshLower(null)
      setCompletedStages([])
      setCurrentStage(0)
    } else {
      setPhotoB(null)
      setCropB(null)
    }
  }

  // Load sample demonstration assets
  const handleLoadDemo = () => {
    guard('Loading demonstration dental photographs…', async () => {
      const blobA = await v1.sample('demo_photo_a.png')
      const resA = await v1.uploadImage(new File([blobA], 'demo_photo_a.png', { type: 'image/png' }), 'A')
      setPhotoA({ ...resA, url: URL.createObjectURL(resA.blob || blobA) })

      const blobB = await v1.sample('demo_photo_b.png')
      const resB = await v1.uploadImage(new File([blobB], 'demo_photo_b.png', { type: 'image/png' }), 'B')
      setPhotoB({ ...resB, url: URL.createObjectURL(resB.blob || blobB) })

      const annData = JSON.parse(await (await v1.sample('demo_annotations.json')).text())
      demoCaninesRef.current = annData.canines
      setJawMode('upper')

      setSession(null)
      setRegistration(null)
      setRegistrationLower(null)
      setMesh(null)
      setMeshLower(null)
    })
  }

  // Step 1 -> Step 2: Start Computer Vision Analysis
  const handleStartAnalysis = () => {
    if (!photoA) return
    guard('Executing tooth region segmentation & landmark estimation…', async () => {
      let s = await v1.createSession(photoA.id, photoB?.id)
      if (demoCaninesRef.current) {
        s = await v1.setAnnotations(s.id, { canines: demoCaninesRef.current })
      }
      setSession(s)
      completeStage(0)
      setCurrentStage(1)
    })
  }

  // Step 2: Update Annotations
  const handleUpdateAnnotations = async (body, persistToBackend = false) => {
    if (!session) return
    if (!persistToBackend) {
      setSession((prev) => ({
        ...prev,
        analysis: { ...prev.analysis, ...body }
      }))
      return
    }
    guard('', async () => {
      const updated = await v1.setAnnotations(session.id, body)
      setSession(updated)
    })
  }

  // Step 2 -> Step 3: Run 3D Model Selection
  const handleRunMatch = () => {
    if (!session) return
    guard('Evaluating 3D arch catalogue & ranking candidates…', async () => {
      const res = await v1.match(session.id, { fov_deg: fovA, jaw: jawMode })
      setSession(res)
      setDeltaA(ZERO_DELTA())
      setDeltaLowerA(ZERO_DELTA())
      setHistoryA({ past: [], future: [] })
      setHistoryLowerA({ past: [], future: [] })
      if (jawMode === 'both') {
        setRegistration(res.registration)
        setRegistrationLower(res.registration_lower)
        const [mUp, mLo] = await Promise.all([
          res.model_id ? v1.mesh(res.model_id) : Promise.resolve(null),
          res.model_id_lower ? v1.mesh(res.model_id_lower) : Promise.resolve(null)
        ])
        setMesh(mUp)
        setMeshLower(mLo)
      } else if (jawMode === 'lower') {
        setRegistration(null)
        setMesh(null)
        setRegistrationLower(res.registration_lower || res.registration)
        const mLo = await v1.mesh(res.model_id_lower || res.model_id)
        setMeshLower(mLo)
      } else {
        setRegistrationLower(null)
        setMeshLower(null)
        setRegistration(res.registration)
        const mUp = await v1.mesh(res.model_id)
        setMesh(mUp)
      }
      completeStage(1)
      setCurrentStage(2)
    })
  }

  // Step 3: Manual Model Replacement from Catalogue
  const handleSelectModel = (modelId, jawSlot = null) => {
    if (!session || !modelId) return
    guard('Loading and placing replacement 3D arch…', async () => {
      const res = await v1.replace(session.id, modelId, jawSlot)
      setSession(res)
      const resolvedJaw = jawSlot || res.registration?.model?.jaw || 'upper'
      if (resolvedJaw === 'lower') {
        setRegistrationLower(res.registration_lower || res.registration)
        const mLo = await v1.mesh(res.model_id_lower || modelId)
        setMeshLower(mLo)
        setDeltaLowerA(ZERO_DELTA())
        setHistoryLowerA({ past: [], future: [] })
      } else {
        setRegistration(res.registration)
        const mUp = await v1.mesh(res.model_id || modelId)
        setMesh(mUp)
        setDeltaA(ZERO_DELTA())
        setHistoryA({ past: [], future: [] })
      }
    })
  }

  // Step 3 -> Step 4: Proceed to Alignment
  const handleProceedToAlignment = () => {
    completeStage(2)
    setCurrentStage(3)
  }

  // Calculated poses for Photo A
  const baseA = useMemo(() => (registration ? poseFromJson(registration.pose) : null), [registration])
  const poseA = useMemo(() => (baseA ? composePose(baseA, deltaA) : null), [baseA, deltaA])
  const baseLowerA = useMemo(() => (registrationLower ? poseFromJson(registrationLower.pose) : null), [registrationLower])
  const poseLowerA = useMemo(() => (baseLowerA ? composePose(baseLowerA, deltaLowerA) : null), [baseLowerA, deltaLowerA])

  // Snap history before manual delta adjustment
  const handleSnapHistory = (target = 'both') => {
    if (target === 'upper' || target === 'both') {
      setHistoryA((h) => ({ past: [...h.past.slice(-30), deltaA], future: [] }))
    }
    if (target === 'lower' || target === 'both') {
      setHistoryLowerA((h) => ({ past: [...h.past.slice(-30), deltaLowerA], future: [] }))
    }
  }

  const handleUndoAlignment = (target = 'both') => {
    if (target === 'upper' || target === 'both') {
      setHistoryA((h) => {
        if (!h.past.length) return h
        const prevDelta = h.past[h.past.length - 1]
        setDeltaA(prevDelta)
        return { past: h.past.slice(0, -1), future: [deltaA, ...h.future] }
      })
    }
    if (target === 'lower' || target === 'both') {
      setHistoryLowerA((h) => {
        if (!h.past.length) return h
        const prevDelta = h.past[h.past.length - 1]
        setDeltaLowerA(prevDelta)
        return { past: h.past.slice(0, -1), future: [deltaLowerA, ...h.future] }
      })
    }
  }

  const handleRedoAlignment = (target = 'both') => {
    if (target === 'upper' || target === 'both') {
      setHistoryA((h) => {
        if (!h.future.length) return h
        const nextDelta = h.future[0]
        setDeltaA(nextDelta)
        return { past: [...h.past, deltaA], future: h.future.slice(1) }
      })
    }
    if (target === 'lower' || target === 'both') {
      setHistoryLowerA((h) => {
        if (!h.future.length) return h
        const nextDelta = h.future[0]
        setDeltaLowerA(nextDelta)
        return { past: [...h.past, deltaLowerA], future: h.future.slice(1) }
      })
    }
  }

  const handleResetAlignment = (target = 'both') => {
    handleSnapHistory(target)
    if (target === 'upper' || target === 'both') setDeltaA(ZERO_DELTA())
    if (target === 'lower' || target === 'both') setDeltaLowerA(ZERO_DELTA())
  }

  // Step 4 -> Step 5: Confirm Alignment
  const handleConfirmAlignment = () => {
    if (!session) return
    const isDirty = deltaA.scale !== 1 || deltaA.rot.some(Boolean) || deltaA.t.some(Boolean)
    const isDirtyLower = deltaLowerA.scale !== 1 || deltaLowerA.rot.some(Boolean) || deltaLowerA.t.some(Boolean)
    const body = {}
    if (isDirty && poseA) body.pose = poseToJson(poseA)
    if (isDirtyLower && poseLowerA) body.pose_lower = poseToJson(poseLowerA)
    guard('Persisting confirmed alignment and creating working copy…', async () => {
      const updated = await v1.confirm(session.id, body)
      setSession(updated)
      completeStage(3)
      setCurrentStage(4)
    })
  }

  // Step 5: Save Version
  const handleSaveVersion = (note) => {
    if (!session) return
    guard('Saving design version…', async () => {
      const updated = await v1.saveVersion(session.id, offsets, note)
      setSession(updated)
    })
  }

  // Step 5: Restore Version
  const handleRestoreVersion = (versionNum) => {
    if (!session) return
    guard(`Restoring version v${versionNum}…`, async () => {
      const targetVer = session.versions.find((v) => v.n === versionNum)
      const updated = await v1.restore(session.id, versionNum)
      setSession(updated)
      setOffsets(targetVer?.tooth_offsets || {})
    })
  }

  // Step 5 -> Step 6: Proceed to Photo B
  const handleProceedToPhotoB = () => {
    if (!photoB) return
    if (!cropB) {
      setCropB([
        Math.round(photoB.width * 0.15),
        Math.round(photoB.height * 0.3),
        Math.round(photoB.width * 0.7),
        Math.round(photoB.height * 0.4)
      ])
    }
    completeStage(4)
    setCurrentStage(5)
  }

  // Step 6: Save Photo B Placement
  const handleSavePlacementB = () => {
    if (!session || !cropB) return
    guard('Saving Photo B placement to session…', async () => {
      const updated = await v1.photoB(session.id, {
        crop: cropB,
        fov_deg: fovB,
        opacity: opacityB,
        layer: layerOrderB,
        mask_polygons: maskPolygonsB,
        delta_lower: meshLower ? deltaLowerB : null,
        version: session.versions?.length || 1
      })
      setSession(updated)
    })
  }

  // Step 6 -> Step 7: Proceed to Compare & Export
  const handleProceedToCompare = () => {
    handleSavePlacementB()
    completeStage(5)
    setCurrentStage(6)
  }

  // Deformed vertices for active edits
  const Vedit = useMemo(() => {
    if (!mesh) return null
    return applyToothOffsets(Float32Array.from(mesh.vertices), mesh.faces, mesh.face_tooth, mesh.teeth, offsets)
  }, [mesh, offsets])

  const VeditLower = useMemo(() => {
    if (!meshLower) return null
    return applyToothOffsets(Float32Array.from(meshLower.vertices), meshLower.faces, meshLower.face_tooth, meshLower.teeth, offsets)
  }, [meshLower, offsets])

  const hasAlignedAny = Boolean(session?.alignment_a || session?.alignment_a_lower)
  const canUndoAny = historyA.past.length > 0 || historyLowerA.past.length > 0
  const canRedoAny = historyA.future.length > 0 || historyLowerA.future.length > 0

  return (
    <>
      <Header
        caseId={caseId}
        backendStatus={backendStatus}
        onNewCase={handleNewCase}
        isBusy={!!busyLabel}
      />

      <div className="clinical-disclaimer">
        <span>
          ⚕ <strong>Clinical Visualization Notice:</strong> 3D models are template priors fitted to patient photographs. Outcomes are simulations for treatment communication, not clinical predictions.
        </span>
        <span style={{ fontSize: 11, opacity: 0.85 }}>VITA 3D Master Integration</span>
      </div>

      <Stepper
        stages={STAGES}
        currentStage={currentStage}
        completedStages={completedStages}
        onSelectStage={(idx) => setCurrentStage(idx)}
      />

      <main className="app-main">
        {busyLabel && (
          <div className="clinical-alert loading" role="status">
            <span>⏳ {busyLabel}</span>
          </div>
        )}

        {errorMessage && (
          <div className="clinical-alert err" role="alert">
            <span>⚠ {errorMessage}</span>
          </div>
        )}

        {/* STAGE 0: Case Setup & Photo Upload */}
        {currentStage === 0 && (
          <CaseUpload
            photoA={photoA}
            photoB={photoB}
            onUpload={handleUploadPhoto}
            onRemovePhoto={handleRemovePhoto}
            onLoadDemo={handleLoadDemo}
            onProceed={handleStartAnalysis}
            isBusy={!!busyLabel}
            catalogueCount={allModels.length || catalogue.length}
          />
        )}

        {/* STAGE 1: Computer Vision Detection & Analysis */}
        {currentStage === 1 && photoA && session && (
          <DetectionAnalysis
            photoA={photoA}
            analysis={session.analysis}
            onUpdateAnnotations={handleUpdateAnnotations}
            onRunMatch={handleRunMatch}
            fov={fovA}
            onChangeFov={setFovA}
            jawMode={jawMode}
            onChangeJawMode={setJawMode}
            isBusy={!!busyLabel}
          />
        )}

        {/* STAGE 2: 3D Model Selection & Inspection */}
        {currentStage === 2 && session && (
          <ModelSelection
            matchResult={session.match}
            matchResultLower={session.match_lower}
            selectedModelId={session.model_id}
            selectedModelIdLower={session.model_id_lower}
            selectedMesh={mesh}
            selectedMeshLower={meshLower}
            jawMode={jawMode}
            catalogue={catalogue}
            allModels={allModels}
            onSelectModel={handleSelectModel}
            onProceedToAlignment={handleProceedToAlignment}
            isBusy={!!busyLabel}
          />
        )}

        {/* STAGE 3: Alignment on Photo A */}
        {currentStage === 3 && photoA && ((registration && mesh && poseA) || (registrationLower && meshLower && poseLowerA)) && (
          <AlignmentView
            photoA={photoA}
            mesh={mesh}
            poseA={poseA}
            cameraK={registration?.camera?.K}
            delta={deltaA}
            onChangeDelta={setDeltaA}
            registrationInfo={registration}
            analysisCanines={session?.analysis?.canines}
            meshLower={meshLower}
            poseLowerA={poseLowerA}
            cameraKLower={registrationLower?.camera?.K}
            deltaLower={deltaLowerA}
            onChangeDeltaLower={setDeltaLowerA}
            registrationInfoLower={registrationLower}
            analysisCaninesLower={session?.analysis?.canines_lower}
            onSnapHistory={handleSnapHistory}
            onUndo={handleUndoAlignment}
            onRedo={handleRedoAlignment}
            canUndo={canUndoAny}
            canRedo={canRedoAny}
            onReset={handleResetAlignment}
            onConfirmAlignment={handleConfirmAlignment}
            isBusy={!!busyLabel}
            globalShade={globalShade}
            globalShadeLower={globalShadeLower}
          />
        )}

        {/* STAGE 4: 3D Model Working Copy & Tooth Editing */}
        {currentStage === 4 && (mesh || meshLower) && hasAlignedAny && (
          <ToothEditor
            mesh={mesh}
            meshLower={meshLower}
            offsets={offsets}
            onChangeOffsets={setOffsets}
            versions={session.versions}
            onSaveVersion={handleSaveVersion}
            onRestoreVersion={handleRestoreVersion}
            onProceedToPhotoB={handleProceedToPhotoB}
            photoB={photoB}
            onUploadPhotoB={handleUploadPhoto('B')}
            isBusy={!!busyLabel}
            globalShade={globalShade}
            onChangeGlobalShade={setGlobalShade}
            globalShadeLower={globalShadeLower}
            onChangeGlobalShadeLower={setGlobalShadeLower}
            toothShades={toothShades}
            onChangeToothShades={setToothShades}
          />
        )}

        {/* STAGE 5: Photo B Smile Simulation */}
        {currentStage === 5 && photoB && (mesh || meshLower) && hasAlignedAny && (
          <SmileSimulation
            photoB={photoB}
            mesh={mesh}
            Vedit={Vedit}
            alignmentA={session.alignment_a}
            meshLower={meshLower}
            VeditLower={VeditLower}
            alignmentALower={session.alignment_a_lower}
            crop={cropB}
            onChangeCrop={setCropB}
            isCropping={isCroppingB}
            setIsCropping={setIsCroppingB}
            fovB={fovB}
            onChangeFovB={setFovB}
            deltaB={deltaB}
            onChangeDeltaB={setDeltaB}
            deltaLowerB={deltaLowerB}
            onChangeDeltaLowerB={setDeltaLowerB}
            opacityB={opacityB}
            onChangeOpacityB={setOpacityB}
            layerOrder={layerOrderB}
            onChangeLayerOrder={setLayerOrderB}
            maskPolygons={maskPolygonsB}
            onChangeMaskPolygons={setMaskPolygonsB}
            onSavePlacement={handleSavePlacementB}
            onProceedToCompare={handleProceedToCompare}
            isBusy={!!busyLabel}
            globalShade={globalShade}
            onChangeGlobalShade={setGlobalShade}
            globalShadeLower={globalShadeLower}
            onChangeGlobalShadeLower={setGlobalShadeLower}
            toothShades={toothShades}
            onChangeToothShades={setToothShades}
          />
        )}

        {/* STAGE 6: Before / After Comparison & Final Export */}
        {currentStage === 6 && photoB && (mesh || meshLower) && hasAlignedAny && (
          <ComparisonExport
            photoB={photoB}
            mesh={mesh}
            Vedit={Vedit}
            alignmentA={session.alignment_a}
            meshLower={meshLower}
            VeditLower={VeditLower}
            alignmentALower={session.alignment_a_lower}
            crop={cropB}
            fovB={fovB}
            deltaB={deltaB}
            deltaLowerB={deltaLowerB}
            opacityB={opacityB}
            layerOrder={layerOrderB}
            maskPolygons={maskPolygonsB}
            sessionData={session}
            isBusy={!!busyLabel}
            globalShade={globalShade}
            globalShadeLower={globalShadeLower}
            toothShades={toothShades}
          />
        )}
      </main>
    </>
  )
}
