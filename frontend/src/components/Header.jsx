import React from 'react'

export default function Header({ caseId, backendStatus, onNewCase, isBusy }) {
  return (
    <header className="app-header">
      <div className="brand-wrapper">
        <div className="brand-logo" title="VITA 3D Digital Dentistry">V3D</div>
        <div>
          <div className="brand-title">
            VITA 3D Dental <em>Visualization</em>
          </div>
          <div className="brand-subtitle">Smile Simulation &amp; 2D–3D Arch Registration</div>
        </div>
      </div>

      <div className="header-status-group">
        {caseId && (
          <div className="status-pill case-pill">
            <span>Case: <strong>{caseId}</strong></span>
          </div>
        )}

        <div className={`status-pill ${backendStatus === 'connected' ? '' : backendStatus === 'connecting' ? 'warn' : 'error'}`}>
          <span className="status-dot"></span>
          <span>{backendStatus === 'connected' ? 'API Online' : backendStatus === 'connecting' ? 'Connecting…' : 'API Offline'}</span>
        </div>

        <button
          type="button"
          className="btn btn-sm btn-outline"
          onClick={onNewCase}
          disabled={isBusy}
          title="Reset current session and begin a new dental case"
        >
          New Case
        </button>
      </div>
    </header>
  )
}
