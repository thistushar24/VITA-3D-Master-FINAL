import React from 'react'

export default function Stepper({ stages, currentStage, completedStages, onSelectStage }) {
  return (
    <nav className="workflow-stepper" aria-label="Clinical Protocol Workflow">
      {stages.map((stage, index) => {
        const isCompleted = completedStages.includes(index)
        const isActive = currentStage === index
        const canAccess = isActive || isCompleted || completedStages.includes(index - 1) || index === 0

        return (
          <button
            key={stage.id}
            type="button"
            className={`step-tab ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''}`}
            disabled={!canAccess}
            onClick={() => onSelectStage(index)}
            title={stage.desc}
          >
            <span className="step-number">
              {isCompleted ? '✓' : index + 1}
            </span>
            <div style={{ textAlign: 'left' }}>
              <div>{stage.title}</div>
            </div>
          </button>
        )
      })}
    </nav>
  )
}
