import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

const PALETTE = [0xf5f3ee, 0xeee9df, 0xfaf7f2, 0xe9e3d8, 0xf2ece3]
const IDENTITY_R = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

function rotVec(R, x, y, z) {
  return [
    R[0][0] * x + R[0][1] * y + R[0][2] * z,
    R[1][0] * x + R[1][1] * y + R[1][2] * z,
    R[2][0] * x + R[2][1] * y + R[2][2] * z,
  ]
}

// Interactive WebGL 3D viewer with OrbitControls, tooth raycasting, wireframe toggle, dual-jaw occlusion layout, and view reset
export default function Viewer({
  meshes = [],
  wireframe = false,
  selected = '',
  onSelectTooth = null,
  showControls = true,
  toothShades = null,
  globalShade = '#EAE0CA',
  globalShadeLower = null
}) {
  const host = useRef(null)
  const api = useRef({})
  const [wire, setWire] = useState(wireframe)
  const [layout, setLayout] = useState('together') // 'together' | 'side'

  useEffect(() => {
    setWire(wireframe)
  }, [wireframe])

  useEffect(() => {
    const el = host.current
    if (!el) return

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x1c211e)

    const w = el.clientWidth || 600
    const h = el.clientHeight || 450
    const camera = new THREE.PerspectiveCamera(40, w / h, 1, 3000)
    camera.position.set(0, -140, -40)
    camera.up.set(0, 0, -1)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(w, h)
    el.appendChild(renderer.domElement)

    // Studio dental lighting
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x262a28, 1.2)
    scene.add(hemiLight)

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.4)
    dirLight1.position.set(60, -90, -120)
    scene.add(dirLight1)

    const dirLight2 = new THREE.DirectionalLight(0xe5e2dc, 0.65)
    dirLight2.position.set(-60, 80, 60)
    scene.add(dirLight2)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.05
    controls.target.set(0, 0, 0)

    const group = new THREE.Group()
    scene.add(group)

    let raf
    const loop = () => {
      controls.update()
      renderer.render(scene, camera)
      raf = requestAnimationFrame(loop)
    }
    loop()

    // Resize handling
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cw = entry.contentRect.width
        const ch = entry.contentRect.height
        if (cw > 0 && ch > 0) {
          camera.aspect = cw / ch
          camera.updateProjectionMatrix()
          renderer.setSize(cw, ch)
        }
      }
    })
    ro.observe(el)

    api.current = { scene, camera, controls, group, renderer, ro }

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      controls.dispose()
      renderer.dispose()
      if (renderer.domElement && el.contains(renderer.domElement)) {
        el.removeChild(renderer.domElement)
      }
    }
  }, [])

  // Raycasting for interactive tooth selection on 3D click
  useEffect(() => {
    const el = host.current
    if (!el || !onSelectTooth) return

    const raycaster = new THREE.Raycaster()
    const mouse = new THREE.Vector2()

    const onClick = (e) => {
      const rect = el.getBoundingClientRect()
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1

      if (!api.current.camera || !api.current.group) return
      raycaster.setFromCamera(mouse, api.current.camera)
      const hits = raycaster.intersectObjects(api.current.group.children)
      if (hits.length > 0) {
        const hit = hits[0]
        const faceIndex = hit.faceIndex
        const meshObj = hit.object
        const toothData = meshObj.userData?.faceTooth
        if (toothData && faceIndex !== undefined && toothData[faceIndex] !== undefined) {
          const tooth = toothData[faceIndex]
          onSelectTooth(String(tooth))
        }
      }
    }

    el.addEventListener('pointerdown', onClick)
    return () => el.removeEventListener('pointerdown', onClick)
  }, [onSelectTooth])

  // Update meshes geometry & materials
  useEffect(() => {
    if (!api.current.group) return
    const { group, camera, controls } = api.current

    // Dispose old geometries and materials
    while (group.children.length > 0) {
      const child = group.children[0]
      if (child.geometry) child.geometry.dispose()
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose())
        else child.material.dispose()
      }
      group.remove(child)
    }

    const validMeshes = (meshes || []).filter((m) => m && m.vertices && m.faces)
    const hasUpperLower =
      validMeshes.length === 2 &&
      validMeshes.some((m) => m.jaw === 'upper') &&
      validMeshes.some((m) => m.jaw === 'lower')

    validMeshes.forEach((m, mi) => {
      const g = new THREE.BufferGeometry()
      const V = Float32Array.from(m.vertices)
      const n = m.faces.length
      const pos = new Float32Array(n * 3)
      const col = new Float32Array(n * 3)
      const R = m.viewer_R || IDENTITY_R
      const c0 = m.center || [0, 0, 0]
      const archBaseShade = (m.jaw === 'lower' && globalShadeLower) ? globalShadeLower : globalShade

      let zMin = Infinity
      let zMax = -Infinity

      for (let f = 0; f < m.face_tooth.length; f++) {
        const tooth = m.face_tooth[f]
        const isSel = String(tooth) === String(selected)
        const customColor = toothShades && (toothShades[tooth] || toothShades[String(tooth)])
        const baseShade = customColor || archBaseShade || PALETTE[tooth % PALETTE.length]
        const c = new THREE.Color(isSel ? 0x3f6251 : baseShade)

        for (let k = 0; k < 3; k++) {
          const vi = m.faces[f * 3 + k]
          const [rx, ry, rz] = rotVec(R, V[vi * 3] - c0[0], V[vi * 3 + 1] - c0[1], V[vi * 3 + 2] - c0[2])
          if (rz < zMin) zMin = rz
          if (rz > zMax) zMax = rz
          pos.set([rx, ry, rz], (f * 3 + k) * 3)
          col.set([c.r, c.g, c.b], (f * 3 + k) * 3)
        }
      }

      g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      g.setAttribute('color', new THREE.BufferAttribute(col, 3))
      g.computeVertexNormals()

      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        wireframe: wire,
        side: THREE.DoubleSide,
        roughness: 0.35,
        metalness: 0.05,
      })

      const meshObj = new THREE.Mesh(g, mat)
      meshObj.userData = { faceTooth: m.face_tooth }
      if (hasUpperLower && layout === 'together') {
        // Camera up is (0, 0, -1), so -z is screen UP and +z is screen DOWN.
        // Place upper arch above z = -1.5 and lower arch below z = +1.5 (3mm occlusal gap).
        const zShift = m.jaw === 'upper' ? -1.5 - zMax : 1.5 - zMin
        meshObj.position.set(0, 0, Number.isFinite(zShift) ? zShift : (m.jaw === 'upper' ? -9 : 9))
      } else {
        const xSpread = validMeshes.length > 1 ? (mi - (validMeshes.length - 1) / 2) * 80 : 0
        meshObj.position.set(xSpread, 0, 0)
      }
      group.add(meshObj)
    })

    api.current.reset = () => {
      camera.position.set(0, validMeshes.length > 1 && layout === 'side' ? -185 : -145, -35)
      camera.up.set(0, 0, -1)
      controls.target.set(0, 0, 0)
      controls.update()
    }
  }, [meshes, wire, selected, toothShades, globalShade, globalShadeLower, layout])

  const multiCount = (meshes || []).filter((m) => m && m.vertices && m.faces).length

  return (
    <div className="viewer-3d-wrap">
      <div ref={host} style={{ width: '100%', height: '100%' }} />
      {showControls && (
        <div className="viewer-3d-overlay-tools">
          {multiCount > 1 && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setLayout(layout === 'together' ? 'side' : 'together')}
              title="Switch between occluded together view and side-by-side view"
            >
              {layout === 'together' ? 'Side by Side' : 'View Together'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => setWire(!wire)}
            title="Toggle Wireframe mode"
          >
            {wire ? 'Surface View' : 'Wireframe View'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => api.current.reset?.()}
            title="Reset 3D camera to frontal view"
          >
            Reset Camera
          </button>
        </div>
      )}
    </div>
  )
}
