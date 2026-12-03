import React, { useRef, useState } from 'react'

export default function CaseUpload({
  photoA,
  photoB,
  onUpload,
  onRemovePhoto,
  onLoadDemo,
  onProceed,
  isBusy,
  catalogueCount
}) {
  const fileInputARef = useRef(null)
  const fileInputBRef = useRef(null)
  const [dragOverA, setDragOverA] = useState(false)
  const [dragOverB, setDragOverB] = useState(false)
  const [uploadError, setUploadError] = useState('')

  const handleFileDrop = (e, role) => {
    e.preventDefault()
    role === 'A' ? setDragOverA(false) : setDragOverB(false)
    const files = e.dataTransfer.files
    if (files && files[0]) {
      validateAndUpload(files[0], role)
    }
  }

  const validateAndUpload = (file, role) => {
    setUploadError('')
    if (!/\.(png|jpe?g)$/i.test(file.name)) {
      setUploadError('Invalid format: Please upload a PNG or JPEG photograph.')
      return
    }
    if (file.size > 20 * 1024 * 1024) {
      setUploadError('File exceeds size limit (maximum 20 MB).')
      return
    }
    onUpload(role)(file)
  }

  return (
    <div className="clinical-card">
      <div className="clinical-card-header">
        <div>
          <div className="card-eyebrow">For Dental Clinicians &amp; Their Patients</div>
          <h2 className="card-title">
            Case Setup &amp; <em>Photograph Intake</em>
          </h2>
          <p className="card-description">
            Upload the patient's primary dental photographs. Photo A is required for arch registration; Photo B is used for smile simulation.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span className="tag-badge cyan">
            Library: {catalogueCount} 3D Dental Models Available
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onLoadDemo}
            disabled={isBusy}
            title="Load sample dental photographs to test the workflow"
          >
            Load Sample Case
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="clinical-alert err">
          <span>⚠ {uploadError}</span>
        </div>
      )}

      <div className="dropzone-grid">
        {/* Photo A Dropzone */}
        <div
          className={`upload-box ${photoA ? 'has-file' : ''} ${dragOverA ? 'dragover' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOverA(true) }}
          onDragLeave={() => setDragOverA(false)}
          onDrop={(e) => handleFileDrop(e, 'A')}
        >
          <input
            type="file"
            ref={fileInputARef}
            style={{ display: 'none' }}
            accept=".png,.jpg,.jpeg"
            onChange={(e) => e.target.files?.[0] && validateAndUpload(e.target.files[0], 'A')}
          />

          {photoA ? (
            <>
              <img src={photoA.url} alt="Photo A Preview" className="preview-image" />
              <div className="upload-title">Photo A — Frontal Retractor View</div>
              <div className="file-meta">
                {photoA.name} · {photoA.width} × {photoA.height} px
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => fileInputARef.current?.click()}
                  disabled={isBusy}
                >
                  Replace
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => onRemovePhoto('A')}
                  disabled={isBusy}
                >
                  Remove
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="upload-icon">📷</div>
              <div className="upload-title">Photo A — Frontal Retractor (Primary)</div>
              <div className="upload-subtitle">
                Clear frontal view with lip retractors exposing maxillary and mandibular teeth. PNG or JPEG up to 20MB.
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => fileInputARef.current?.click()}
                disabled={isBusy}
              >
                Select Photo A
              </button>
            </>
          )}
        </div>

        {/* Photo B Dropzone */}
        <div
          className={`upload-box ${photoB ? 'has-file' : ''} ${dragOverB ? 'dragover' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOverB(true) }}
          onDragLeave={() => setDragOverB(false)}
          onDrop={(e) => handleFileDrop(e, 'B')}
        >
          <input
            type="file"
            ref={fileInputBRef}
            style={{ display: 'none' }}
            accept=".png,.jpg,.jpeg"
            onChange={(e) => e.target.files?.[0] && validateAndUpload(e.target.files[0], 'B')}
          />

          {photoB ? (
            <>
              <img src={photoB.url} alt="Photo B Preview" className="preview-image" />
              <div className="upload-title">Photo B — Natural Smile Portrait</div>
              <div className="file-meta">
                {photoB.name} · {photoB.width} × {photoB.height} px
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => fileInputBRef.current?.click()}
                  disabled={isBusy}
                >
                  Replace
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => onRemovePhoto('B')}
                  disabled={isBusy}
                >
                  Remove
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="upload-icon">😊</div>
              <div className="upload-title">Photo B — Natural Smile (Secondary)</div>
              <div className="upload-subtitle">
                Natural smiling face photograph for smile simulation. Can also be added later before Step 6.
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => fileInputBRef.current?.click()}
                disabled={isBusy}
              >
                Select Photo B (Optional)
              </button>
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16 }}>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {photoA ? '✓ Primary photograph verified and ready for computer vision analysis.' : 'Awaiting Photo A upload.'}
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onProceed}
          disabled={!photoA || isBusy}
        >
          Start Dental Analysis →
        </button>
      </div>
    </div>
  )
}
