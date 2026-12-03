import { projectVerts, apply } from './geom.js'

function ensureRgb(c) {
  if (!c) return [238, 232, 220]
  if (Array.isArray(c)) return c
  if (typeof c === 'string' && c.startsWith('#')) {
    const num = parseInt(c.slice(1), 16)
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
  }
  return [238, 232, 220]
}

// High-clarity painter's-algorithm render of one or more meshes onto a 2D canvas
// (triangles from all meshes are depth-sorted together far-to-near for accurate inter-arch occlusion).
export function drawMeshes(ctx, items = [], defaults = {}) {
  const validItems = (items || []).filter((it) => it && it.mesh && it.V && it.pose && it.K)
  if (validItems.length === 0) return

  const order = []
  const prepared = validItems.map((it, idx) => {
    const { uv, z } = projectVerts(it.V, it.pose, it.K)
    const F = it.mesh.faces
    for (let f = 0; f < F.length / 3; f++) {
      const a = F[f * 3], b = F[f * 3 + 1], c = F[f * 3 + 2]
      if (z[a] > 1 && z[b] > 1 && z[c] > 1) {
        order.push([idx, f, (z[a] + z[b] + z[c]) / 3])
      }
    }
    return {
      ...it,
      uv,
      F,
      alpha: it.alpha ?? defaults.alpha ?? 0.6,
      selected: it.selected ?? defaults.selected ?? null,
      wire: it.wire ?? defaults.wire ?? false,
      color: ensureRgb(it.color ?? defaults.color ?? [238, 232, 220]),
      toothColors: it.toothColors ?? defaults.toothColors ?? null
    }
  })

  // Sort far to near across all meshes together
  order.sort((p, q) => q[2] - p[2])

  ctx.save()
  ctx.lineJoin = 'round'

  for (const [idx, f] of order) {
    const it = prepared[idx]
    const V = it.V
    const F = it.F
    const uv = it.uv
    const [a, b, c] = [F[f * 3], F[f * 3 + 1], F[f * 3 + 2]]
    const e1 = [V[b * 3] - V[a * 3], V[b * 3 + 1] - V[a * 3 + 1], V[b * 3 + 2] - V[a * 3 + 2]]
    const e2 = [V[c * 3] - V[a * 3], V[c * 3 + 1] - V[a * 3 + 1], V[c * 3 + 2] - V[a * 3 + 2]]

    // Normal in camera space
    const n = apply(it.pose.R, [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0]
    ])
    const len = Math.hypot(...n) || 1

    // Back-face culling for solid front enamel surfaces
    if (!it.wire && n[2] / len > 0.1) continue

    // Smooth anatomical dental shading (directional light + ambient floor)
    const cosTheta = Math.max(0, -n[2] / len)
    const sh = Math.min(1, Math.max(0.35, cosTheta * 0.65 + 0.35))
    const toothId = it.mesh.face_tooth?.[f]
    const isSel = it.selected && String(toothId) === String(it.selected)
    const rawCol = (it.toothColors && toothId && it.toothColors[toothId]) || it.color
    const faceCol = ensureRgb(rawCol)

    ctx.globalAlpha = Math.max(0, Math.min(1, it.alpha))
    ctx.lineWidth = it.wire ? 0.75 : 0.5

    if (isSel) {
      ctx.fillStyle = `rgb(${Math.round(250 * sh)},${Math.round(158 * sh)},${Math.round(11 * sh)})`
      ctx.strokeStyle = '#d97706'
    } else {
      ctx.fillStyle = `rgb(${Math.round(faceCol[0] * sh)},${Math.round(faceCol[1] * sh)},${Math.round(faceCol[2] * sh)})`
      ctx.strokeStyle = 'rgba(70, 85, 105, 0.45)'
    }

    ctx.beginPath()
    ctx.moveTo(uv[a * 2], uv[a * 2 + 1])
    ctx.lineTo(uv[b * 2], uv[b * 2 + 1])
    ctx.lineTo(uv[c * 2], uv[c * 2 + 1])
    ctx.closePath()

    if (!it.wire) ctx.fill()
    if (it.wire || isSel) ctx.stroke()
  }

  ctx.restore()
}

// Convenience single-mesh wrapper (backwards compatible)
export function drawMesh(ctx, mesh, V, pose, K, opts = {}) {
  drawMeshes(ctx, [{ mesh, V, pose, K, ...opts }], opts)
}
