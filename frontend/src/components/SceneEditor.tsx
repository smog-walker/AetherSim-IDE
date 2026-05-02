import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import './SceneEditor.css'

type SceneObjectAssetRef = {
  kind: 'part' | 'device' | 'plugin'
  id: number
}

type SceneObjectAnchor = {
  name: string
  position: [number, number, number]
  rotation: [number, number, number]
}

type SceneObjectMount = {
  parent_id: string
  parent_anchor: string
  self_anchor: string
  offset_pos: [number, number, number]
  offset_rot: [number, number, number]
}

type SceneObjectItem = {
  id: string
  name: string
  source_data: string
  position: [number, number, number]
  rotation: [number, number, number]
  scale: [number, number, number]
  asset_ref?: SceneObjectAssetRef | null
  parent_id?: string | null
  anchors?: SceneObjectAnchor[]
  mount?: SceneObjectMount | null
  meta?: Record<string, unknown>
}

type ScenePayload = {
  unit: 'mm'
  objects: SceneObjectItem[]
}

type ApiResponse<T> = {
  success: boolean
  message: string
  data: T
}

type Props = {
  projectId: number | null
  activeUserConfigId: string
  refreshToken?: number
  onError: (message: string) => void
  onRequestEditCode?: (payload: {
    id: string
    name: string
    source_data: string
    asset_ref?: SceneObjectAssetRef | null
  }) => void
  onCodeModulesChange?: (payload: { openmv: boolean; stm32: boolean }) => void
}

const emptyScenePayload: ScenePayload = { unit: 'mm', objects: [] }

const toVec3 = (v: THREE.Vector3): [number, number, number] => [v.x, v.y, v.z]

const createId = () => (globalThis.crypto?.randomUUID?.() ?? `obj-${Date.now()}-${Math.random()}`)
const glowColorMap = {
  red: 0xff3b3b,
  blue: 0x3b82f6,
  yellow: 0xfacc15,
} as const
type GlowColorKey = keyof typeof glowColorMap
export type SceneEditorHandle = {
  openImportDialog: () => void
  setTransformMode: (mode: 'translate' | 'rotate' | 'scale') => void
  setGlowColor: (color: GlowColorKey) => void
  addPrimitiveCube: (name: string) => void
  addRootPrimitive: (payload: {
    name: string
    primitiveKind?: 'chassis' | 'wheel' | 'camera' | 'controller' | 'cube'
    assetRef?: SceneObjectAssetRef | null
  }) => void
  attachPrimitiveToSelected: (payload: {
    name: string
    primitiveKind: 'wheel' | 'camera' | 'controller' | 'cube'
    parentAnchor?: string
    assetRef?: SceneObjectAssetRef | null
  }) => void
  getSelectedSummary: () => { id: string; name: string; anchors: SceneObjectAnchor[] } | null
  setObjectPoseByNameIncludes: (
    keys: string[],
    pose: { x_mm: number; y_mm: number; heading_rad: number }
  ) => boolean
  moveObjectPoseByNameIncludes: (
    keys: string[],
    pose: { x_mm: number; y_mm: number; heading_rad: number },
    speedMmS?: number
  ) => boolean
  setCarTrailPoints: (points: Array<{ x_mm: number; y_mm: number }>) => void
  clearCarTrailPoints: () => void
  removeObjectByNameIncludes: (keys: string[]) => boolean
  removeSelectedObject: () => void
  saveScene: () => Promise<void>
  loadScene: () => Promise<void>
}

const createPrimitiveObject = (sourceData: string, name: string) => {
  const sceneObject = new THREE.Group()
  sceneObject.name = name

  // 临时统一为可见的黑色立方体占位件，便于快速放置和选中。
  const kind = sourceData.startsWith('primitive:') ? sourceData.slice('primitive:'.length) : 'cube'
  const size =
    kind === 'chassis'
      ? 260
      : kind === 'wheel'
        ? 120
        : kind === 'camera'
          ? 90
          : kind === 'controller'
            ? 110
            : kind === 'sensor'
              ? 80
              : 200
  const geometry = new THREE.BoxGeometry(size, size, size)
  const cube = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color: '#111111',
      metalness: 0.15,
      roughness: 0.65,
    })
  )
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: '#5a5a5a' })
  )
  sceneObject.add(cube)
  sceneObject.add(edges)
  return sceneObject
}

const SceneEditor = forwardRef<SceneEditorHandle, Props>(function SceneEditor(
  { projectId, activeUserConfigId, refreshToken, onError, onRequestEditCode, onCodeModulesChange },
  ref
) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const orbitRef = useRef<OrbitControls | null>(null)
  const transformRef = useRef<TransformControls | null>(null)
  const objectsMapRef = useRef<Map<string, THREE.Object3D>>(new Map())
  const moveTargetsRef = useRef<Map<string, { x_mm: number; y_mm: number; heading_rad: number; speed_mm_s: number }>>(
    new Map()
  )
  const carTrailRef = useRef<{ points: THREE.Points; geometry: THREE.BufferGeometry } | null>(null)
  const raycasterRef = useRef(new THREE.Raycaster())
  const pointerRef = useRef(new THREE.Vector2())
  const rafIdRef = useRef<number | null>(null)
  const selectedIdRef = useRef<string | null>(null)

  const [objects, setObjects] = useState<SceneObjectItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mode, setMode] = useState<'translate' | 'rotate' | 'scale'>('translate')
  const [glowColor, setGlowColor] = useState<GlowColorKey>('red')
  const [listCollapsed, setListCollapsed] = useState(false)
  const [contextMenu, setContextMenu] = useState<{
    open: boolean
    x: number
    y: number
    id: string | null
  }>({ open: false, x: 0, y: 0, id: null })
  const objectsRef = useRef<SceneObjectItem[]>([])

  const loader = useMemo(() => new GLTFLoader(), [])
  useEffect(() => {
    objectsRef.current = objects
    const hasOpenmv = objects.some((obj) => {
      const source = String(obj.source_data ?? '').toLowerCase()
      const meta = (obj.meta ?? {}) as Record<string, unknown>
      const codeModule = String(meta.code_module ?? '').toLowerCase()
      return source.includes('primitive:camera') || codeModule === 'openmv'
    })
    const hasStm32 = objects.some((obj) => {
      const source = String(obj.source_data ?? '').toLowerCase()
      const meta = (obj.meta ?? {}) as Record<string, unknown>
      const codeModule = String(meta.code_module ?? '').toLowerCase()
      return source.includes('primitive:controller') || codeModule === 'stm32'
    })
    onCodeModulesChange?.({ openmv: hasOpenmv, stm32: hasStm32 })
  }, [objects])

  const applySelectedGlow = (object3d: THREE.Object3D, enabled: boolean) => {
    object3d.traverse((node) => {
      const mesh = node as THREE.Mesh
      if (!mesh.isMesh) return
      const materialList = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materialList.forEach((material) => {
        if (!(material instanceof THREE.MeshStandardMaterial)) return
        const userData = material.userData as Record<string, unknown>
        if (enabled) {
          if (typeof userData.__prevEmissive !== 'number') {
            userData.__prevEmissive = material.emissive.getHex()
          }
          if (typeof userData.__prevEmissiveIntensity !== 'number') {
            userData.__prevEmissiveIntensity = material.emissiveIntensity ?? 1
          }
          material.emissive.setHex(glowColorMap[glowColor])
          material.emissiveIntensity = 0.9
          return
        }

        const prevEmissive =
          typeof userData.__prevEmissive === 'number' ? userData.__prevEmissive : 0x000000
        const prevEmissiveIntensity =
          typeof userData.__prevEmissiveIntensity === 'number' ? userData.__prevEmissiveIntensity : 1
        material.emissive.setHex(prevEmissive)
        material.emissiveIntensity = prevEmissiveIntensity
      })
    })
  }

  const getSelectedObjectSummary = () => {
    const selectedId = selectedIdRef.current
    if (!selectedId) return null
    const obj = objectsRef.current.find((item) => item.id === selectedId)
    if (!obj) return null
    return { id: obj.id, name: obj.name, anchors: obj.anchors ?? [] }
  }

  const syncObjectState = (id: string, object3d: THREE.Object3D) => {
    setObjects((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              position: toVec3(object3d.position),
              rotation: toVec3(object3d.rotation as unknown as THREE.Vector3),
              scale: toVec3(object3d.scale),
            }
          : item
      )
    )
  }

  const attachSelection = (id: string | null) => {
    const previousId = selectedIdRef.current
    if (previousId && previousId !== id) {
      const previousObject = objectsMapRef.current.get(previousId)
      if (previousObject) applySelectedGlow(previousObject, false)
    }
    setSelectedId(id)
    selectedIdRef.current = id
    const transform = transformRef.current
    if (!transform) return
    if (!id) {
      transform.detach()
      return
    }
    const target = objectsMapRef.current.get(id)
    if (!target) {
      transform.detach()
      return
    }
    applySelectedGlow(target, true)
    transform.attach(target)
  }

  const clearSceneObjects = () => {
    if (!sceneRef.current) return
    objectsMapRef.current.forEach((object) => object.parent?.remove(object))
    objectsMapRef.current.clear()
    setObjects([])
    attachSelection(null)
    const trail = carTrailRef.current
    if (trail) {
      trail.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3))
      trail.geometry.computeBoundingSphere()
    }
  }

  const loadObjectFromData = async (
    payload: Pick<
      SceneObjectItem,
      'id' | 'name' | 'source_data' | 'position' | 'rotation' | 'scale' | 'parent_id' | 'anchors' | 'asset_ref' | 'mount' | 'meta'
    >
  ) => {
    const root = payload.source_data.startsWith('primitive:')
      ? createPrimitiveObject(payload.source_data, payload.name)
      : (await loader.loadAsync(payload.source_data)).scene
    root.name = payload.name
    root.userData.sceneObjectId = payload.id
    root.userData.parentSceneObjectId = payload.parent_id ?? null
    root.userData.assetRef = payload.asset_ref ?? null
    root.userData.anchors = payload.anchors ?? []
    root.userData.mount = payload.mount ?? null
    root.userData.meta = payload.meta ?? {}
    root.position.set(...payload.position)
    root.rotation.set(...payload.rotation)
    root.scale.set(...payload.scale)
    root.traverse((child: THREE.Object3D) => {
      child.userData.sceneObjectId = payload.id
    })
    objectsMapRef.current.set(payload.id, root)
    return root
  }

  const loadSceneFromServer = async () => {
    if (!projectId) return
    const response = await fetch(`/api/v1/projects/${projectId}/scene`)
    if (!response.ok) throw new Error('读取项目场景失败')
    const payload: ApiResponse<ScenePayload> = await response.json()
    const sceneData = payload.data ?? emptyScenePayload
    clearSceneObjects()
    const scene = sceneRef.current
    if (!scene) return
    for (const item of sceneData.objects) {
      await loadObjectFromData(item)
    }
    for (const item of sceneData.objects) {
      const obj = objectsMapRef.current.get(item.id)
      if (!obj) continue
      const parentId = item.parent_id ?? null
      if (parentId) {
        const parentObj = objectsMapRef.current.get(parentId)
        if (parentObj) {
          parentObj.add(obj)
          continue
        }
      }
      scene.add(obj)
    }
    setObjects(sceneData.objects)
    if (sceneData.objects.length > 0) attachSelection(sceneData.objects[0].id)
  }

  const saveSceneToServer = async () => {
    if (!projectId) throw new Error('请先选择项目')
    const synced = objects.map((item) => {
      const object = objectsMapRef.current.get(item.id)
      if (!object) return item
      return {
        ...item,
        position: toVec3(object.position),
        rotation: [object.rotation.x, object.rotation.y, object.rotation.z] as [number, number, number],
        scale: toVec3(object.scale),
      }
    })
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (activeUserConfigId.trim()) {
      headers['X-User-Config-Id'] = activeUserConfigId.trim()
    }
    const response = await fetch(`/api/v1/projects/${projectId}/scene`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ unit: 'mm', objects: synced }),
    })
    if (!response.ok) throw new Error('保存项目场景失败，请检查权限用户ID')
    setObjects(synced)
  }

  const importFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.glb') && !file.name.toLowerCase().endsWith('.gltf')) {
      throw new Error('仅支持 .glb/.gltf 文件')
    }

    const sourceData = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('读取模型文件失败'))
      reader.readAsDataURL(file)
    })

    const id = createId()
    const name = file.name.replace(/\.(glb|gltf)$/i, '')
    await loadObjectFromData({
      id,
      name,
      source_data: sourceData,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    setObjects((prev) => [
      ...prev,
      {
        id,
        name,
        source_data: sourceData,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
    ])
    attachSelection(id)
  }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#101521')
    sceneRef.current = scene

    const camera = new THREE.PerspectiveCamera(60, host.clientWidth / host.clientHeight, 0.1, 20000)
    camera.position.set(1200, 800, 1200)
    cameraRef.current = camera

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(host.clientWidth, host.clientHeight)
    rendererRef.current = renderer
    host.appendChild(renderer.domElement)

    const ambient = new THREE.AmbientLight('#ffffff', 0.9)
    scene.add(ambient)
    const directional = new THREE.DirectionalLight('#ffffff', 0.8)
    directional.position.set(1200, 1800, 900)
    scene.add(directional)
    scene.add(new THREE.GridHelper(4000, 40, '#4e5d84', '#2b3345'))
    scene.add(new THREE.AxesHelper(500))

    const carTrailGeometry = new THREE.BufferGeometry()
    carTrailGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3))
    const carTrailPoints = new THREE.Points(
      carTrailGeometry,
      new THREE.PointsMaterial({ color: 0x22c55e, size: 10, sizeAttenuation: true })
    )
    carTrailPoints.name = 'car-trail'
    carTrailPoints.frustumCulled = false
    scene.add(carTrailPoints)
    carTrailRef.current = { points: carTrailPoints, geometry: carTrailGeometry }

    const orbit = new OrbitControls(camera, renderer.domElement)
    orbit.enableDamping = true
    orbitRef.current = orbit

    const transform = new TransformControls(camera, renderer.domElement)
    transform.setMode(mode)
    transform.addEventListener('dragging-changed', (event) => {
      orbit.enabled = !(event.value as boolean)
    })
    transform.addEventListener('objectChange', () => {
      const id = selectedId
      if (!id) return
      const obj = objectsMapRef.current.get(id)
      if (!obj) return
      syncObjectState(id, obj)
    })
    scene.add(transform.getHelper())
    transformRef.current = transform

    const clickHandler = (evt: MouseEvent) => {
      setContextMenu((prev) => (prev.open ? { ...prev, open: false, id: null } : prev))
      const target = renderer.domElement
      const rect = target.getBoundingClientRect()
      pointerRef.current.x = ((evt.clientX - rect.left) / rect.width) * 2 - 1
      pointerRef.current.y = -((evt.clientY - rect.top) / rect.height) * 2 + 1
      raycasterRef.current.setFromCamera(pointerRef.current, camera)
      const intersects = raycasterRef.current.intersectObjects(scene.children, true)
      const first = intersects.find((hit: THREE.Intersection) => hit.object.userData.sceneObjectId)
      if (!first) {
        attachSelection(null)
        return
      }
      const id = String(first.object.userData.sceneObjectId)
      attachSelection(id)
    }
    renderer.domElement.addEventListener('pointerdown', clickHandler)

    const contextMenuHandler = (evt: MouseEvent) => {
      evt.preventDefault()
      const target = renderer.domElement
      const rect = target.getBoundingClientRect()
      pointerRef.current.x = ((evt.clientX - rect.left) / rect.width) * 2 - 1
      pointerRef.current.y = -((evt.clientY - rect.top) / rect.height) * 2 + 1
      raycasterRef.current.setFromCamera(pointerRef.current, camera)
      const intersects = raycasterRef.current.intersectObjects(scene.children, true)
      const first = intersects.find((hit: THREE.Intersection) => hit.object.userData.sceneObjectId)
      if (!first) {
        attachSelection(null)
        setContextMenu({ open: false, x: 0, y: 0, id: null })
        return
      }
      const id = String(first.object.userData.sceneObjectId)
      attachSelection(id)
      const hostRect = host.getBoundingClientRect()
      const x = evt.clientX - hostRect.left
      const y = evt.clientY - hostRect.top
      setContextMenu({ open: true, x, y, id })
    }
    renderer.domElement.addEventListener('contextmenu', contextMenuHandler)

    const resize = () => {
      const el = hostRef.current
      if (!el || !rendererRef.current || !cameraRef.current) return
      rendererRef.current.setSize(el.clientWidth, el.clientHeight)
      cameraRef.current.aspect = el.clientWidth / el.clientHeight
      cameraRef.current.updateProjectionMatrix()
    }
    window.addEventListener('resize', resize)

    const clock = new THREE.Clock()
    const loop = () => {
      const dt = clock.getDelta()
      const moveTargets = moveTargetsRef.current
      if (moveTargets.size > 0) {
        moveTargets.forEach((target, id) => {
          const obj = objectsMapRef.current.get(id)
          if (!obj) {
            moveTargets.delete(id)
            return
          }
          const toX = target.x_mm
          const toZ = target.y_mm
          const dx = toX - obj.position.x
          const dz = toZ - obj.position.z
          const dist = Math.sqrt(dx * dx + dz * dz)
          const step = Math.max(0, target.speed_mm_s) * dt
          if (dist <= Math.max(0.001, step)) {
            obj.position.set(toX, obj.position.y, toZ)
            obj.rotation.set(0, target.heading_rad, 0)
            moveTargets.delete(id)
            syncObjectState(id, obj)
            return
          }
          const inv = 1 / dist
          obj.position.x += dx * inv * step
          obj.position.z += dz * inv * step
          obj.rotation.y = target.heading_rad
        })
      }
      orbit.update()
      renderer.render(scene, camera)
      rafIdRef.current = requestAnimationFrame(loop)
    }
    loop()

    return () => {
      renderer.domElement.removeEventListener('pointerdown', clickHandler)
      renderer.domElement.removeEventListener('contextmenu', contextMenuHandler)
      window.removeEventListener('resize', resize)
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current)
      transform.dispose()
      orbit.dispose()
      renderer.dispose()
      if (carTrailRef.current) {
        carTrailRef.current.points.parent?.remove(carTrailRef.current.points)
        carTrailRef.current.geometry.dispose()
        ;(carTrailRef.current.points.material as THREE.Material).dispose()
        carTrailRef.current = null
      }
      host.removeChild(renderer.domElement)
    }
  }, [])

  useEffect(() => {
    transformRef.current?.setMode(mode)
  }, [mode])

  useEffect(() => {
    if (!selectedId) return
    const selectedObject = objectsMapRef.current.get(selectedId)
    if (!selectedObject) return
    applySelectedGlow(selectedObject, true)
  }, [glowColor, selectedId])

  useEffect(() => {
    if (!projectId) {
      clearSceneObjects()
      return
    }
    loadSceneFromServer().catch((err) => onError(err instanceof Error ? err.message : '加载场景失败'))
  }, [projectId, refreshToken])

  const onPickFiles = async (evt: ChangeEvent<HTMLInputElement>) => {
    const file = evt.target.files?.[0]
    if (!file) return
    try {
      await importFile(file)
    } catch (err) {
      onError(err instanceof Error ? err.message : '导入模型失败')
    } finally {
      evt.target.value = ''
    }
  }

  const removeSelected = () => {
    const removingId = selectedIdRef.current
    if (!removingId) return
    setContextMenu({ open: false, x: 0, y: 0, id: null })

    const idsToRemove = new Set<string>()
    const queue: string[] = [removingId]
    const snapshot = objectsRef.current
    while (queue.length > 0) {
      const currentId = queue.shift()
      if (!currentId) continue
      if (idsToRemove.has(currentId)) continue
      idsToRemove.add(currentId)
      for (const item of snapshot) {
        if (item.parent_id === currentId) queue.push(item.id)
      }
    }

    attachSelection(null)

    idsToRemove.forEach((id) => {
      moveTargetsRef.current.delete(id)
    })

    idsToRemove.forEach((id) => {
      const object = objectsMapRef.current.get(id)
      if (!object) return
      object.parent?.remove(object)
      if (!object.parent) {
        sceneRef.current?.remove(object)
      }
      objectsMapRef.current.delete(id)
    })

    setObjects((prev) => prev.filter((item) => !idsToRemove.has(item.id)))
  }

  const requestEditSelected = () => {
    const id = selectedIdRef.current
    if (!id) return
    const obj = objectsRef.current.find((item) => item.id === id)
    if (!obj) return
    setContextMenu({ open: false, x: 0, y: 0, id: null })
    onRequestEditCode?.({ id: obj.id, name: obj.name, source_data: obj.source_data, asset_ref: obj.asset_ref ?? null })
  }

  const addSceneObject = async (payload: SceneObjectItem) => {
    const root = await loadObjectFromData(payload)
    const scene = sceneRef.current
    const parentId = payload.parent_id ?? null
    if (parentId) {
      const parentObj = objectsMapRef.current.get(parentId)
      if (parentObj) {
        parentObj.add(root)
      } else {
        scene?.add(root)
      }
    } else {
      scene?.add(root)
    }
    setObjects((prev) => [...prev, payload])
    attachSelection(payload.id)
    syncObjectState(payload.id, root)
  }

  const setPoseByNameIncludes = (
    keys: string[],
    pose: { x_mm: number; y_mm: number; heading_rad: number }
  ) => {
    const match = objectsRef.current.find((obj) => keys.some((k) => obj.name.includes(k)))
    if (!match) return false
    const root = objectsMapRef.current.get(match.id)
    if (!root) return false
    root.position.set(pose.x_mm, root.position.y, pose.y_mm)
    root.rotation.set(0, pose.heading_rad, 0)
    syncObjectState(match.id, root)
    return true
  }

  const movePoseByNameIncludes = (
    keys: string[],
    pose: { x_mm: number; y_mm: number; heading_rad: number },
    speedMmS: number = 400
  ) => {
    const match = objectsRef.current.find((obj) => keys.some((k) => obj.name.includes(k)))
    if (!match) return false
    const root = objectsMapRef.current.get(match.id)
    if (!root) return false
    moveTargetsRef.current.set(match.id, {
      x_mm: pose.x_mm,
      y_mm: pose.y_mm,
      heading_rad: pose.heading_rad,
      speed_mm_s: Number.isFinite(speedMmS) ? Math.max(0, speedMmS) : 400,
    })
    return true
  }

  const setCarTrailPoints = (points: Array<{ x_mm: number; y_mm: number }>) => {
    const trail = carTrailRef.current
    if (!trail) return
    const maxPoints = 600
    const trimmed = points.length > maxPoints ? points.slice(points.length - maxPoints) : points
    const positions = new Float32Array(trimmed.length * 3)
    for (let i = 0; i < trimmed.length; i += 1) {
      const p = trimmed[i]
      positions[i * 3] = Number(p.x_mm || 0)
      positions[i * 3 + 1] = 2
      positions[i * 3 + 2] = Number(p.y_mm || 0)
    }
    trail.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    trail.geometry.computeBoundingSphere()
  }

  const clearCarTrailPoints = () => {
    const trail = carTrailRef.current
    if (!trail) return
    trail.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3))
    trail.geometry.computeBoundingSphere()
  }

  const removeByNameIncludes = (keys: string[]) => {
    const match = objectsRef.current.find((obj) => keys.some((k) => obj.name.includes(k)))
    if (!match) return false
    attachSelection(match.id)
    removeSelected()
    return true
  }

  useImperativeHandle(
    ref,
    () => ({
      openImportDialog: () => fileInputRef.current?.click(),
      setTransformMode: (nextMode) => setMode(nextMode),
      setGlowColor: (nextColor) => setGlowColor(nextColor),
      addPrimitiveCube: (name: string) => {
        const id = createId()
        const sourceData = name.includes('底盘') ? 'primitive:chassis' : 'primitive:cube'
        const anchors: SceneObjectAnchor[] = name.includes('底盘')
          ? [
              { name: 'origin', position: [0, 0, 0], rotation: [0, 0, 0] },
              { name: 'wheel_fl', position: [-130, -130, 130], rotation: [0, 0, 0] },
              { name: 'wheel_fr', position: [130, -130, 130], rotation: [0, 0, 0] },
              { name: 'wheel_rl', position: [-130, -130, -130], rotation: [0, 0, 0] },
              { name: 'wheel_rr', position: [130, -130, -130], rotation: [0, 0, 0] },
              { name: 'camera_front', position: [0, 60, 150], rotation: [0, 0, 0] },
            ]
          : [{ name: 'origin', position: [0, 0, 0], rotation: [0, 0, 0] }]
        void addSceneObject({
          id,
          name: name.trim() || `对象#${id}`,
          source_data: sourceData,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          anchors,
          parent_id: null,
          asset_ref: null,
          mount: null,
          meta: {},
        })
      },
      addRootPrimitive: ({ name, primitiveKind, assetRef }) => {
        const finalName = name.trim() || `对象#${Date.now()}`
        const kind = primitiveKind ?? (finalName.includes('底盘') ? 'chassis' : 'cube')
        const id = createId()
        const anchors: SceneObjectAnchor[] =
          kind === 'chassis'
            ? [
                { name: 'origin', position: [0, 0, 0], rotation: [0, 0, 0] },
                { name: 'wheel_fl', position: [-130, -130, 130], rotation: [0, 0, 0] },
                { name: 'wheel_fr', position: [130, -130, 130], rotation: [0, 0, 0] },
                { name: 'wheel_rl', position: [-130, -130, -130], rotation: [0, 0, 0] },
                { name: 'wheel_rr', position: [130, -130, -130], rotation: [0, 0, 0] },
                { name: 'camera_front', position: [0, 60, 150], rotation: [0, 0, 0] },
              ]
            : [{ name: 'origin', position: [0, 0, 0], rotation: [0, 0, 0] }]
        const meta: Record<string, unknown> =
          kind === 'camera'
            ? { code_module: 'openmv' }
            : kind === 'controller'
              ? { code_module: 'stm32' }
              : {}
        void addSceneObject({
          id,
          name: finalName,
          source_data: `primitive:${kind}`,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          anchors,
          parent_id: null,
          asset_ref: assetRef ?? null,
          mount: null,
          meta,
        })
      },
      attachPrimitiveToSelected: ({ name, primitiveKind, parentAnchor, assetRef }) => {
        const selectedId = selectedIdRef.current
        if (!selectedId) {
          onError('请先在场景中选中一个对象作为父对象')
          return
        }
        const parent = objectsRef.current.find((item) => item.id === selectedId)
        const anchors = parent?.anchors ?? [{ name: 'origin', position: [0, 0, 0], rotation: [0, 0, 0] }]
        const anchorName = (parentAnchor?.trim() || 'origin').toString()
        const match = anchors.find((a) => a.name === anchorName) ?? anchors[0]
        const id = createId()
        const meta: Record<string, unknown> =
          primitiveKind === 'camera'
            ? { code_module: 'openmv' }
            : primitiveKind === 'controller'
              ? { code_module: 'stm32' }
              : {}
        void addSceneObject({
          id,
          name: name.trim() || `组件#${id}`,
          source_data: `primitive:${primitiveKind}`,
          position: match.position,
          rotation: match.rotation,
          scale: [1, 1, 1],
          parent_id: selectedId,
          asset_ref: assetRef ?? null,
          anchors: [{ name: 'origin', position: [0, 0, 0], rotation: [0, 0, 0] }],
          mount: {
            parent_id: selectedId,
            parent_anchor: match.name,
            self_anchor: 'origin',
            offset_pos: [0, 0, 0],
            offset_rot: [0, 0, 0],
          },
          meta,
        })
      },
      getSelectedSummary: () => getSelectedObjectSummary(),
      setObjectPoseByNameIncludes: (keys, pose) => setPoseByNameIncludes(keys, pose),
      moveObjectPoseByNameIncludes: (keys, pose, speedMmS) => movePoseByNameIncludes(keys, pose, speedMmS),
      setCarTrailPoints: (points) => setCarTrailPoints(points),
      clearCarTrailPoints: () => clearCarTrailPoints(),
      removeObjectByNameIncludes: (keys) => removeByNameIncludes(keys),
      removeSelectedObject: () => removeSelected(),
      saveScene: async () => {
        await saveSceneToServer()
      },
      loadScene: async () => {
        await loadSceneFromServer()
      },
    }),
    [saveSceneToServer, loadSceneFromServer]
  )

  return (
    <section className="scene-editor">
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf"
        className="hidden-file"
        onChange={onPickFiles}
      />
      <div className="scene-main">
        <div className="scene-canvas" ref={hostRef}>
          {contextMenu.open ? (
            <div
              className="scene-context-menu"
              style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <button onClick={requestEditSelected}>编辑</button>
              <button onClick={removeSelected}>删除</button>
            </div>
          ) : null}
        </div>
        <section className={listCollapsed ? 'object-panel collapsed' : 'object-panel'}>
          <div className="object-panel-header">
            <strong>对象列表</strong>
            <button onClick={() => setListCollapsed((prev) => !prev)}>
              {listCollapsed ? '展开' : '收起'}
            </button>
          </div>
          {!listCollapsed ? (
            <ul className="object-panel-list">
              {objects.length === 0 ? <li>暂无对象</li> : null}
              {objects.map((item) => {
                const maxDepth = 6
                let depth = 0
                let cursor: SceneObjectItem | undefined = item
                while (cursor?.parent_id && depth < maxDepth) {
                  const parent = objectsRef.current.find((node) => node.id === cursor?.parent_id)
                  if (!parent) break
                  depth += 1
                  cursor = parent
                }
                const prefix = depth > 0 ? `${'—'.repeat(depth)} ` : ''
                return (
                <li key={item.id}>
                  <button
                    className={item.id === selectedId ? 'obj-btn active' : 'obj-btn'}
                    onClick={() => attachSelection(item.id)}
                  >
                    {prefix}
                    {item.name}
                  </button>
                </li>
                )
              })}
            </ul>
          ) : null}
        </section>
      </div>
    </section>
  )
})

export default SceneEditor
