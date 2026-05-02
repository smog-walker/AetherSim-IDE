import { useEffect, useRef, useState } from 'react'
import SceneEditor, { type SceneEditorHandle } from './components/SceneEditor'
import './App.css'

type EntityItem = {
  id: number
  name?: string
  status?: string
  [key: string]: unknown
}

type ListPayload<T> = {
  items: T[]
  pagination: {
    page: number
    page_size: number
    total: number
  }
}

type ApiResponse<T> = {
  success: boolean
  message: string
  data: T
}

type WsEvent = {
  event: string
  message?: string
  simulation_id?: number
  status?: string
  [key: string]: unknown
}

type SimulationItem = EntityItem & {
  project_id?: number
  fps?: number
  sensor_latency_ms?: number
}

type CarSession = {
  id: string
  project_id: number
  running: boolean
  tick: number
  dt_ms: number
  target_x_mm: number
  target_y_mm: number
  pose: { x_mm: number; y_mm: number; heading_rad: number }
  pwm: { left: number; right: number }
  logs: string[]
  history: Array<{ tick: number; x_mm: number; y_mm: number; distance_mm: number }>
  openmv_error?: string | null
  stm32_error?: string | null
}

type CodeDiagnostic = {
  file: string
  severity: 'error' | 'warning' | 'info'
  line: number
  col: number
  message: string
}

type CodeCheckResult = {
  diagnostics: CodeDiagnostic[]
  ok: boolean
}

type ProjectTemplateType = 'empty' | 'robot' | 'car'
type EntryMode = 'login' | 'register'
type BootStep = 'auth' | 'pick-project' | 'workspace'
type SceneToolMode = 'translate' | 'rotate' | 'scale'
type SceneGlowColor = 'red' | 'blue' | 'yellow'
type HardwareBase = 'car' | 'robot'
type CodeEditorTarget = 'openmv' | 'stm32'

type ProjectSceneObject = {
  id: string
  name: string
  source_data: string
  position: [number, number, number]
  rotation: [number, number, number]
  scale: [number, number, number]
  parent_id?: string | null
  anchors?: Array<{ name: string; position: [number, number, number]; rotation: [number, number, number] }>
  asset_ref?: { kind: 'part' | 'device' | 'plugin'; id: number } | null
  mount?: {
    parent_id: string
    parent_anchor: string
    self_anchor: string
    offset_pos: [number, number, number]
    offset_rot: [number, number, number]
  } | null
  meta?: Record<string, unknown>
}

type UserConfigItem = EntityItem & {
  username?: string
  preferences?: Record<string, unknown>
}

function App() {
  type NavKey = 'scene' | 'assets' | 'sim' | 'debug' | 'system'
  type AssetKind = 'part' | 'device' | 'plugin'
  type BottomTab = 'problems' | 'events'
  type ProblemItem = { id: string; message: string; at: string }

  const [status, setStatus] = useState('checking...')
  const [error, setError] = useState('')
  const [bootStep, setBootStep] = useState<BootStep>('auth')
  const [activityBarCollapsed, setActivityBarCollapsed] = useState(false)
  const [bottomPanelCollapsed, setBottomPanelCollapsed] = useState(false)
  const [bottomTab, setBottomTab] = useState<BottomTab>('problems')
  const [problems, setProblems] = useState<ProblemItem[]>([])
  const [entryMode, setEntryMode] = useState<EntryMode>('login')
  const [authUsername, setAuthUsername] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authDisplayName, setAuthDisplayName] = useState('游客')
  const [projectQuery, setProjectQuery] = useState('')
  const [activeNav, setActiveNav] = useState<NavKey>('scene')
  const [sceneToolMode, setSceneToolMode] = useState<SceneToolMode>('translate')
  const [sceneGlowColor, setSceneGlowColor] = useState<SceneGlowColor>('red')
  const [activeAssetKind, setActiveAssetKind] = useState<AssetKind>('part')
  const [activeAssetId, setActiveAssetId] = useState<number | null>(null)
  const [hardwareBase, setHardwareBase] = useState<HardwareBase>('car')
  const [assetName, setAssetName] = useState('')
  const [assetMetaJson, setAssetMetaJson] = useState('{}')
  const [attachPrimitiveKind, setAttachPrimitiveKind] = useState<'wheel' | 'camera' | 'controller' | 'cube'>('wheel')
  const [attachAnchor, setAttachAnchor] = useState('wheel_fl')
  const [autoSyncCarPose, setAutoSyncCarPose] = useState(true)
  const [pendingFocusEditor, setPendingFocusEditor] = useState<CodeEditorTarget | null>(null)
  const [showHelp, setShowHelp] = useState(false)
  const [showCreateProjectDialog, setShowCreateProjectDialog] = useState(false)
  const [newProjectType, setNewProjectType] = useState<ProjectTemplateType>('empty')
  const [newProjectName, setNewProjectName] = useState('新建项目')
  const [projects, setProjects] = useState<EntityItem[]>([])
  const [parts, setParts] = useState<EntityItem[]>([])
  const [devices, setDevices] = useState<EntityItem[]>([])
  const [plugins, setPlugins] = useState<EntityItem[]>([])
  const [simulations, setSimulations] = useState<SimulationItem[]>([])
  const [projectName, setProjectName] = useState('新建机器人项目')
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null)
  const [activeUserConfigId, setActiveUserConfigId] = useState('')
  const [sceneRefreshToken, setSceneRefreshToken] = useState(0)
  const [simulationStatusFilter, setSimulationStatusFilter] = useState('')
  const [simulationProjectFilter, setSimulationProjectFilter] = useState('')
  const [simulationDetail, setSimulationDetail] = useState<SimulationItem | null>(null)
  const [historyStats, setHistoryStats] = useState<Record<string, unknown> | null>(null)
  const [systemStatus, setSystemStatus] = useState<Record<string, unknown>>({})
  const [roadmap, setRoadmap] = useState<Array<Record<string, unknown>>>([])
  const [events, setEvents] = useState<WsEvent[]>([])
  const [codeModules, setCodeModules] = useState<{ openmv: boolean; stm32: boolean }>({ openmv: false, stm32: false })
  const [openmvCode, setOpenmvCode] = useState('')
  const [stm32Code, setStm32Code] = useState('')
  const [targetXmm, setTargetXmm] = useState('1500')
  const [targetYmm, setTargetYmm] = useState('0')
  const [carSessionId, setCarSessionId] = useState('')
  const [carSession, setCarSession] = useState<CarSession | null>(null)
  const sceneEditorRef = useRef<SceneEditorHandle | null>(null)
  const openmvEditorRef = useRef<HTMLTextAreaElement | null>(null)
  const stm32EditorRef = useRef<HTMLTextAreaElement | null>(null)

  const reportProblem = (message: string) => {
    setError(message)
    setProblems((prev) => [
      { id: `${Date.now()}-${Math.random()}`, message, at: new Date().toLocaleTimeString() },
      ...prev,
    ].slice(0, 50))
    setBottomPanelCollapsed(false)
    setBottomTab('problems')
  }

  const openmvCodeEmptyTemplate =
    `def openmv_step(input):\n` +
    `    return {\n` +
    `        "target_visible": False,\n` +
    `        "target_offset_mm": 0,\n` +
    `    }\n`

  const stm32CodeEmptyTemplate =
    `def stm32_step(input):\n` +
    `    return {\n` +
    `        "left_pwm": 0,\n` +
    `        "right_pwm": 0,\n` +
    `    }\n`

  useEffect(() => {
    const bootstrap = async () => {
      try {
        const [healthRes] = await Promise.all([
          fetch('/api/v1/health'),
          refreshAll(),
          loadSystemData(),
        ])
        if (!healthRes.ok) throw new Error(`HTTP ${healthRes.status}`)
        const health = await healthRes.json()
        setStatus(health.status ?? 'unknown')
      } catch (err) {
        setStatus('offline')
      reportProblem(err instanceof Error ? err.message : 'unknown error')
      }
    }

    bootstrap()
  }, [])

  useEffect(() => {
    const ws = setupSimulationWs(activeProjectId)
    return () => {
      ws?.close()
    }
  }, [activeProjectId])

  useEffect(() => {
    if (!activeProjectId) return
    const selected = projects.find((project) => Number(project.id) === activeProjectId)
    if (selected) {
      setProjectQuery(String(selected.name ?? `项目#${selected.id}`))
      const platform = String((selected.target_platform as string | undefined) ?? '')
      if (platform === 'robot') setHardwareBase('robot')
      if (platform === 'car') setHardwareBase('car')
    }
  }, [activeProjectId, projects])

  useEffect(() => {
    if (activeNav !== 'debug') return
    if (!pendingFocusEditor) return
    const target = pendingFocusEditor === 'openmv' ? openmvEditorRef.current : stm32EditorRef.current
    target?.focus()
    setPendingFocusEditor(null)
  }, [activeNav, pendingFocusEditor])

  const getList = async <T,>(path: string) => {
    const response = await fetch(path)
    if (!response.ok) throw new Error(`请求失败: ${path}`)
    const payload: ApiResponse<ListPayload<T>> = await response.json()
    return payload.data.items
  }

  const getSingle = async <T,>(path: string) => {
    const response = await fetch(path)
    if (!response.ok) throw new Error(`请求失败: ${path}`)
    const payload: ApiResponse<T> = await response.json()
    return payload.data
  }

  const refreshAll = async () => {
    const [projectItems, partItems, deviceItems, pluginItems, simulationItems] = await Promise.all([
      getList<EntityItem>('/api/v1/projects'),
      getList<EntityItem>('/api/v1/parts'),
      getList<EntityItem>('/api/v1/devices'),
      getList<EntityItem>('/api/v1/plugins'),
      getList<EntityItem>('/api/v1/simulations'),
    ])
    setProjects(projectItems)
    setParts(partItems)
    setDevices(deviceItems)
    setPlugins(pluginItems)
    setSimulations(simulationItems)
    if (projectItems.length > 0 && !activeProjectId) {
      setActiveProjectId(Number(projectItems[0].id))
    }
    if (simulationItems.length > 0) {
      setSimulationDetail(simulationItems[0])
    }
  }

  const loadSystemData = async () => {
    const [statusRes, roadmapRes] = await Promise.all([
      fetch('/api/v1/system/status'),
      fetch('/api/v1/system/roadmap'),
    ])
    if (!statusRes.ok || !roadmapRes.ok) throw new Error('加载系统信息失败')
    const statusPayload: ApiResponse<Record<string, unknown>> = await statusRes.json()
    const roadmapPayload: ApiResponse<Array<Record<string, unknown>>> = await roadmapRes.json()
    setSystemStatus(statusPayload.data)
    setRoadmap(roadmapPayload.data)
  }

  const setupSimulationWs = (projectId: number | null) => {
    if (!projectId) return null
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${protocol}://${window.location.host}/api/v1/ws/sim/${projectId}`)
    ws.onmessage = (evt) => {
      try {
        const payload = JSON.parse(evt.data) as WsEvent
        setEvents((prev) => [payload, ...prev].slice(0, 10))
      } catch {
        setEvents((prev) => [{ event: 'parse_error', message: '消息解析失败' }, ...prev].slice(0, 10))
      }
    }
    ws.onerror = () => {
      setEvents((prev) => [{ event: 'ws_error', message: 'WebSocket 连接异常' }, ...prev].slice(0, 10))
    }
    return ws
  }

  const listUserConfigs = async () => {
    const data = await getSingle<ListPayload<UserConfigItem>>('/api/v1/user-configs?page=1&page_size=100')
    return data.items
  }

  const handleRegister = async () => {
    const username = authUsername.trim()
    const password = authPassword.trim()
    if (!username || !password) throw new Error('请输入用户名和密码')
    const response = await fetch('/api/v1/user-configs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        preferences: { theme: 'dark', auth_password: password },
        license_tier: 'community',
        cloud_sync_enabled: false,
      }),
    })
    if (!response.ok) throw new Error('注册失败，用户名可能已存在')
    const payload: ApiResponse<{ id: number; username: string }> = await response.json()
    setActiveUserConfigId(String(payload.data.id))
    setAuthDisplayName(payload.data.username)
    await refreshAll()
    setBootStep('pick-project')
  }

  const handleLogin = async () => {
    const username = authUsername.trim()
    const password = authPassword.trim()
    if (!username || !password) throw new Error('请输入用户名和密码')
    const users = await listUserConfigs()
    const matched = users.find((item) => String(item.username ?? '') === username)
    if (!matched) throw new Error('用户不存在，请先注册')
    const savedPassword = String((matched.preferences?.auth_password as string | undefined) ?? '')
    if (savedPassword !== password) throw new Error('密码错误')
    setActiveUserConfigId(String(matched.id))
    setAuthDisplayName(username)
    await refreshAll()
    setBootStep('pick-project')
  }

  const enterAsGuest = async () => {
    setActiveUserConfigId('')
    setAuthDisplayName('游客')
    setBootStep('pick-project')
    try {
      await refreshAll()
    } catch (err) {
      reportProblem(err instanceof Error ? `游客模式数据加载失败：${err.message}` : '游客模式数据加载失败')
    }
  }

  const enterWorkspace = async () => {
    if (!activeProjectId) throw new Error('请先选择项目')
    setBootStep('workspace')
  }

  const createTemplatePart = async (name: string, category: string, mass: number) => {
    const response = await fetch('/api/v1/parts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        category,
        model_path: null,
        mass,
        physics: { preset: true },
      }),
    })
    if (!response.ok) throw new Error(`初始化配件失败: ${name}`)
  }

  const createSceneObject = (
    id: string,
    name: string,
    source_data: string,
    position: [number, number, number],
    scale: [number, number, number],
    rotation: [number, number, number] = [0, 0, 0]
  ): ProjectSceneObject => ({
    id,
    name,
    source_data,
    position,
    rotation,
    scale,
  })

  const buildTemplateSceneObjects = (
    templateType: ProjectTemplateType,
    suffix: number
  ): ProjectSceneObject[] => {
    if (templateType === 'robot') {
      return [
        createSceneObject(
          `robot-chassis-${suffix}`,
          '机器人底盘',
          'primitive:chassis',
          [0, 120, 0],
          [420, 120, 520]
        ),
      ]
    }

    if (templateType === 'car') {
      return [
        createSceneObject(
          `car-chassis-${suffix}`,
          '小车底盘',
          'primitive:chassis',
          [0, 95, 0],
          [380, 90, 520]
        ),
      ]
    }

    return []
  }

  const saveTemplateScene = async (projectId: number, objects: ProjectSceneObject[]) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (activeUserConfigId.trim()) {
      headers['X-User-Config-Id'] = activeUserConfigId.trim()
    }
    const response = await fetch(`/api/v1/projects/${projectId}/scene`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ unit: 'mm', objects }),
    })
    if (!response.ok) throw new Error('模板场景写入失败')
  }

  const createProjectByTemplate = async () => {
    const finalName = newProjectName.trim() || projectName.trim() || '新建项目'
    const platform =
      newProjectType === 'empty' ? 'generic' : newProjectType === 'robot' ? 'robot' : 'car'
    const description =
      newProjectType === 'empty'
        ? '空项目'
        : newProjectType === 'robot'
          ? '机器人模板项目（已初始化底盘）'
          : '小车模板项目（已初始化底盘）'
    const response = await fetch('/api/v1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: finalName,
        description,
        target_platform: platform,
      }),
    })
    if (!response.ok) throw new Error('创建项目失败')
    const payload: ApiResponse<EntityItem> = await response.json()
    const projectId = Number(payload.data.id)
    setActiveProjectId(projectId)
    setProjectName(finalName)
    const templateSuffix = Date.now()
    const templateSceneObjects = buildTemplateSceneObjects(newProjectType, templateSuffix)

    if (newProjectType === 'robot') {
      await Promise.all([createTemplatePart(`机器人底盘-${templateSuffix}`, 'chassis', 8)])
    }

    if (newProjectType === 'car') {
      await Promise.all([createTemplatePart(`小车底盘-${templateSuffix}`, 'chassis', 5)])
      setTargetXmm('1800')
      setTargetYmm('0')
    }

    if (templateSceneObjects.length > 0) {
      await saveTemplateScene(projectId, templateSceneObjects)
    }

    await refreshAll()
    setActiveNav('scene')
    setShowCreateProjectDialog(false)
    setBootStep('workspace')
  }


  const createPart = async () => {
    const response = await fetch('/api/v1/parts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `配件-${Date.now()}`,
        category: 'sensor',
        model_path: 'models/imu.glb',
        mass: 0.12,
        physics: { friction: 0.5 },
      }),
    })
    if (!response.ok) throw new Error('创建配件失败')
    await refreshAll()
  }

  const createDevice = async () => {
    const response = await fetch('/api/v1/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `ESP32-${Date.now()}`,
        platform: 'esp32',
        protocol: 'uart',
        pin_map: { tx: 1, rx: 3 },
        build_config: { baudrate: 115200 },
      }),
    })
    if (!response.ok) throw new Error('创建设备失败')
    await refreshAll()
  }

  const createPlugin = async () => {
    const response = await fetch('/api/v1/plugins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `imu-plugin-${Date.now()}`,
        plugin_type: 'sensor',
        enabled: true,
        capabilities: { imu: true },
      }),
    })
    if (!response.ok) throw new Error('创建插件失败')
    await refreshAll()
  }

  const getAssetItems = (kind: AssetKind) => {
    if (kind === 'part') return parts
    if (kind === 'device') return devices
    return plugins
  }

  const toPrettyJson = (value: unknown) => JSON.stringify(value ?? {}, null, 2)

  const loadAssetToEditor = (kind: AssetKind, id: number | null) => {
    setActiveAssetKind(kind)
    setActiveAssetId(id)
    if (!id) {
      setAssetName('')
      setAssetMetaJson('{}')
      return
    }
    const item = getAssetItems(kind).find((it) => Number(it.id) === id)
    if (!item) return
    setAssetName(String(item.name ?? ''))
    if (kind === 'part') {
      setAssetMetaJson(
        toPrettyJson({
          category: item.category ?? '',
          mass: item.mass ?? 0,
          model_path: item.model_path ?? null,
          physics: item.physics ?? {},
        })
      )
      return
    }
    if (kind === 'device') {
      setAssetMetaJson(
        toPrettyJson({
          platform: item.platform ?? '',
          protocol: item.protocol ?? '',
          pin_map: item.pin_map ?? {},
          build_config: item.build_config ?? {},
        })
      )
      return
    }
    setAssetMetaJson(
      toPrettyJson({
        plugin_type: item.plugin_type ?? '',
        enabled: Boolean(item.enabled ?? true),
        capabilities: item.capabilities ?? {},
      })
    )
  }

  const saveAssetConfig = async () => {
    if (!activeAssetId) throw new Error('请先选择要配置的对象')
    const meta = JSON.parse(assetMetaJson || '{}') as Record<string, unknown>
    if (activeAssetKind === 'part') {
      const response = await fetch(`/api/v1/parts/${activeAssetId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: assetName.trim() || `配件-${activeAssetId}`,
          category: meta.category ?? 'sensor',
          model_path: meta.model_path ?? null,
          mass: Number(meta.mass ?? 0.1),
          physics: meta.physics ?? {},
        }),
      })
      if (!response.ok) throw new Error('保存配件配置失败')
    } else if (activeAssetKind === 'device') {
      const response = await fetch(`/api/v1/devices/${activeAssetId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: assetName.trim() || `设备-${activeAssetId}`,
          platform: meta.platform ?? 'stm32',
          protocol: meta.protocol ?? 'uart',
          pin_map: meta.pin_map ?? {},
          build_config: meta.build_config ?? {},
        }),
      })
      if (!response.ok) throw new Error('保存设备配置失败')
    } else {
      const response = await fetch(`/api/v1/plugins/${activeAssetId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: assetName.trim() || `插件-${activeAssetId}`,
          plugin_type: meta.plugin_type ?? 'sensor',
          enabled: Boolean(meta.enabled ?? true),
          capabilities: meta.capabilities ?? {},
        }),
      })
      if (!response.ok) throw new Error('保存插件配置失败')
    }
    await refreshAll()
    loadAssetToEditor(activeAssetKind, activeAssetId)
  }

  const deleteAsset = async () => {
    if (!activeAssetId) throw new Error('请先选择要删除的对象')
    const path =
      activeAssetKind === 'part'
        ? `/api/v1/parts/${activeAssetId}`
        : activeAssetKind === 'device'
          ? `/api/v1/devices/${activeAssetId}`
          : `/api/v1/plugins/${activeAssetId}`
    const response = await fetch(path, { method: 'DELETE' })
    if (!response.ok) throw new Error('删除对象失败')
    setActiveAssetId(null)
    setAssetName('')
    setAssetMetaJson('{}')
    await refreshAll()
  }

  const getWriteHeaders = () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (activeUserConfigId.trim()) {
      headers['X-User-Config-Id'] = activeUserConfigId.trim()
    }
    return headers
  }

  const startSimulation = async () => {
    if (!activeProjectId) {
      throw new Error('请先创建项目')
    }
    const response = await fetch('/api/v1/simulations', {
      method: 'POST',
      headers: getWriteHeaders(),
      body: JSON.stringify({
        project_id: activeProjectId,
        fps: 60,
        sensor_latency_ms: 4,
      }),
    })
    if (!response.ok) throw new Error('启动仿真失败')
    await refreshAll()
  }

  const filterSimulations = async () => {
    const query = new URLSearchParams()
    if (simulationStatusFilter) query.set('status', simulationStatusFilter)
    if (simulationProjectFilter) query.set('project_id', simulationProjectFilter)
    const response = await fetch(`/api/v1/simulations?${query.toString()}`)
    if (!response.ok) throw new Error('筛选仿真任务失败')
    const payload: ApiResponse<ListPayload<SimulationItem>> = await response.json()
    setSimulations(payload.data.items)
    if (payload.data.items.length > 0) {
      setSimulationDetail(payload.data.items[0])
    }
  }

  const loadSimulationDetail = async (simulationId: number) => {
    const response = await fetch(`/api/v1/simulations/${simulationId}`)
    if (!response.ok) throw new Error('加载仿真详情失败')
    const payload: ApiResponse<SimulationItem> = await response.json()
    setSimulationDetail(payload.data)
  }

  const stopSimulation = async () => {
    if (!activeProjectId) throw new Error('请先选择项目')
    const runningForProject = simulations.find(
      (item) => Number(item.project_id) === activeProjectId && String(item.status) === 'running'
    )
    if (!runningForProject) throw new Error('当前项目没有可停止的运行中仿真任务')
    const response = await fetch(`/api/v1/simulations/${runningForProject.id}/stop`, {
      method: 'POST',
      headers: activeUserConfigId.trim() ? { 'X-User-Config-Id': activeUserConfigId.trim() } : undefined,
    })
    if (!response.ok) throw new Error('停止仿真失败')
    await refreshAll()
  }


  const loadSimulationHistoryStats = async () => {
    const query = new URLSearchParams()
    if (simulationStatusFilter) query.set('status', simulationStatusFilter)
    if (simulationProjectFilter) query.set('project_id', simulationProjectFilter)
    const response = await fetch(`/api/v1/simulations/history/stats?${query.toString()}`)
    if (!response.ok) throw new Error('加载历史统计失败')
    const payload: ApiResponse<Record<string, unknown>> = await response.json()
    setHistoryStats(payload.data)
  }

  const exportSimulationCsv = () => {
    const query = new URLSearchParams()
    if (simulationStatusFilter) query.set('status', simulationStatusFilter)
    if (simulationProjectFilter) query.set('project_id', simulationProjectFilter)
    const url = `/api/v1/simulations/history/export.csv?${query.toString()}`
    window.open(url, '_blank')
  }

  const runAction = async (action: () => Promise<void>) => {
    try {
      setError('')
      await action()
    } catch (err) {
      reportProblem(err instanceof Error ? err.message : '执行失败')
    }
  }

  const checkBuild = async () => {
    const response = await fetch('/api/v1/build/check', {
      method: 'POST',
      headers: getWriteHeaders(),
      body: JSON.stringify({
        openmv_code: codeModules.openmv ? openmvCode : '',
        stm32_code: codeModules.stm32 ? stm32Code : '',
      }),
    })
    if (!response.ok) throw new Error('编译检查失败')
    const payload: ApiResponse<CodeCheckResult> = await response.json()
    const result = payload.data
    const diagnostics = Array.isArray(result?.diagnostics) ? result.diagnostics : []
    if (diagnostics.length === 0) {
      reportProblem('编译检查通过：0 个问题')
      return
    }

    const now = new Date().toLocaleTimeString()
    const nextItems = diagnostics.map((item) => {
      const sev = String(item.severity || 'error').toUpperCase()
      const file = String(item.file || 'code')
      const line = Number(item.line || 1)
      const col = Number(item.col || 1)
      const message = String(item.message || 'unknown')
      return {
        id: `${Date.now()}-${Math.random()}`,
        at: now,
        message: `${file}:${line}:${col} [${sev}] ${message}`,
      }
    })

    setProblems((prev) => [...nextItems, ...prev].slice(0, 50))
    setError(result?.ok ? `编译检查：${diagnostics.length} 条提示` : `编译检查：${diagnostics.length} 条问题`)
    setBottomPanelCollapsed(false)
    setBottomTab('problems')
  }

  const upsertMovingTargetObject = (x_mm: number, y_mm: number) => {
    const keys = ['目标物体', '目标点', 'car-target']
    const applied = sceneEditorRef.current?.moveObjectPoseByNameIncludes(keys, { x_mm, y_mm, heading_rad: 0 }, 350)
    if (applied) return
    sceneEditorRef.current?.addPrimitiveCube('目标物体')
    setTimeout(() => {
      sceneEditorRef.current?.moveObjectPoseByNameIncludes(keys, { x_mm, y_mm, heading_rad: 0 }, 350)
    }, 0)
  }

  const startCarSim = async () => {
    if (!activeProjectId) throw new Error('请先选择项目')
    const response = await fetch('/api/v1/car-sim/start', {
      method: 'POST',
      headers: getWriteHeaders(),
      body: JSON.stringify({
        project_id: activeProjectId,
        openmv_code: codeModules.openmv ? openmvCode : '',
        stm32_code: codeModules.stm32 ? stm32Code : '',
        dt_ms: 50,
        target_x_mm: Number(targetXmm || '0'),
        target_y_mm: Number(targetYmm || '0'),
      }),
    })
    if (!response.ok) {
      if (response.status === 403 && !activeUserConfigId.trim()) {
        const sandboxName = `游客小车沙盒-${Date.now()}`
        const createRes = await fetch('/api/v1/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: sandboxName, description: 'guest sandbox', target_platform: 'car' }),
        })
        if (!createRes.ok) throw new Error('游客模式下无权限启动会话，且创建沙盒项目失败')
        const created: ApiResponse<{ id: number }> = await createRes.json()
        setActiveProjectId(created.data.id)
        await refreshAll()
        sceneEditorRef.current?.addPrimitiveCube('小车底盘')
        const retry = await fetch('/api/v1/car-sim/start', {
          method: 'POST',
          headers: getWriteHeaders(),
          body: JSON.stringify({
            project_id: created.data.id,
            openmv_code: codeModules.openmv ? openmvCode : '',
            stm32_code: codeModules.stm32 ? stm32Code : '',
            dt_ms: 50,
            target_x_mm: Number(targetXmm || '0'),
            target_y_mm: Number(targetYmm || '0'),
          }),
        })
        if (!retry.ok) throw new Error('已创建游客沙盒项目，但仍无法启动小车仿真会话')
        const payload: ApiResponse<CarSession> = await retry.json()
        setCarSession(payload.data)
        setCarSessionId(payload.data.id)
        await syncCarPoseToScene(payload.data)
        return
      }
      throw new Error('启动小车仿真会话失败')
    }
    const payload: ApiResponse<CarSession> = await response.json()
    setCarSession(payload.data)
    setCarSessionId(payload.data.id)
    upsertMovingTargetObject(payload.data.target_x_mm, payload.data.target_y_mm)
    await syncCarPoseToScene(payload.data)
  }

  const setCarTarget = async () => {
    const sessionId = carSession?.id ?? carSessionId
    if (!sessionId) throw new Error('请先启动或加载小车会话')
    const response = await fetch(`/api/v1/car-sim/${sessionId}/target`, {
      method: 'POST',
      headers: getWriteHeaders(),
      body: JSON.stringify({
        target_x_mm: Number(targetXmm || '0'),
        target_y_mm: Number(targetYmm || '0'),
      }),
    })
    if (!response.ok) {
      let detail = ''
      try {
        const payload: ApiResponse<unknown> = await response.json()
        detail = payload?.message ? `：${payload.message}` : ''
      } catch {
        detail = ''
      }
      throw new Error(`设置目标位置失败${detail}`)
    }
    const payload: ApiResponse<CarSession> = await response.json()
    setCarSession(payload.data)
    upsertMovingTargetObject(payload.data.target_x_mm, payload.data.target_y_mm)
  }

  const loadCarSim = async () => {
    if (!carSessionId.trim()) throw new Error('请输入会话ID')
    const response = await fetch(`/api/v1/car-sim/${carSessionId}`)
    if (!response.ok) throw new Error('加载小车会话失败')
    const payload: ApiResponse<CarSession> = await response.json()
    setCarSession(payload.data)
    upsertMovingTargetObject(payload.data.target_x_mm, payload.data.target_y_mm)
    await syncCarPoseToScene(payload.data)
  }

  const stepCarSim = async (count: number) => {
    const sessionId = carSession?.id ?? carSessionId
    if (!sessionId) throw new Error('请先启动或加载小车会话')
    const response = await fetch(`/api/v1/car-sim/${sessionId}/step`, {
      method: 'POST',
      headers: getWriteHeaders(),
      body: JSON.stringify({ count }),
    })
    if (!response.ok) throw new Error('小车会话步进失败')
    const payload: ApiResponse<CarSession> = await response.json()
    setCarSession(payload.data)
    await syncCarPoseToScene(payload.data)
  }

  const stopCarSim = async () => {
    const sessionId = carSession?.id ?? carSessionId
    if (!sessionId) throw new Error('请先启动或加载小车会话')
    const response = await fetch(`/api/v1/car-sim/${sessionId}/stop`, {
      method: 'POST',
      headers: activeUserConfigId.trim() ? { 'X-User-Config-Id': activeUserConfigId.trim() } : undefined,
    })
    if (!response.ok) throw new Error('停止小车会话失败')
    const payload: ApiResponse<CarSession> = await response.json()
    setCarSession(payload.data)
  }

  const navTitleMap: Record<NavKey, string> = {
    scene: '场景',
    assets: '配件',
    sim: '仿真',
    debug: '运行调试',
    system: '系统',
  }

  const applyHardwareBase = async (base: HardwareBase) => {
    setHardwareBase(base)
    if (base === 'robot') {
      sceneEditorRef.current?.addPrimitiveCube('机器人底盘')
      return
    }
    setTargetXmm('1800')
    setTargetYmm('0')
    sceneEditorRef.current?.addPrimitiveCube('小车底盘')
  }

  const syncCarPoseToScene = async (session: CarSession) => {
    if (!activeProjectId) return
    try {
      const historyPoints = (session.history ?? []).map((p) => ({ x_mm: p.x_mm, y_mm: p.y_mm }))
      historyPoints.push({ x_mm: session.pose.x_mm, y_mm: session.pose.y_mm })
      sceneEditorRef.current?.setCarTrailPoints(historyPoints)
    } catch {}
    if (autoSyncCarPose) {
      const applied = sceneEditorRef.current?.setObjectPoseByNameIncludes(
        ['小车底盘', '机器人底盘', 'car-chassis', 'robot-chassis'],
        session.pose
      )
      if (!applied) {
        sceneEditorRef.current?.addPrimitiveCube('小车底盘')
        sceneEditorRef.current?.setObjectPoseByNameIncludes(['小车底盘'], session.pose)
      }
    }
    const sceneRes = await fetch(`/api/v1/projects/${activeProjectId}/scene`)
    if (!sceneRes.ok) throw new Error('读取场景失败，无法同步小车位置')
    const scenePayload: ApiResponse<{ unit: 'mm'; objects: ProjectSceneObject[] }> = await sceneRes.json()
    const sceneData = scenePayload.data
    const objectIndex = sceneData.objects.findIndex((obj) =>
      ['小车底盘', '机器人底盘', 'car-chassis', 'robot-chassis'].some((k) => obj.name.includes(k))
    )
    if (objectIndex < 0) return
    const target = sceneData.objects[objectIndex]
    const next = {
      ...target,
      position: [session.pose.x_mm, target.position[1], session.pose.y_mm] as [number, number, number],
      rotation: [0, session.pose.heading_rad, 0] as [number, number, number],
    }
    const nextObjects = [...sceneData.objects]
    nextObjects[objectIndex] = next
    const putRes = await fetch(`/api/v1/projects/${activeProjectId}/scene`, {
      method: 'PUT',
      headers: getWriteHeaders(),
      body: JSON.stringify({ unit: 'mm', objects: nextObjects }),
    })
    if (!putRes.ok) {
      if (putRes.status === 403 && !activeUserConfigId.trim()) return
      throw new Error('同步小车位置到场景失败')
    }
    setSceneRefreshToken((prev) => prev + 1)
  }

  const applySceneMode = (mode: SceneToolMode) => {
    setSceneToolMode(mode)
    sceneEditorRef.current?.setTransformMode(mode)
  }

  const applySceneGlow = (color: SceneGlowColor) => {
    setSceneGlowColor(color)
    sceneEditorRef.current?.setGlowColor(color)
  }

  const requestEditCodeForObject = (payload: { id: string; name: string; source_data: string }) => {
    setActiveNav('debug')
    const name = String(payload.name ?? '')
    const source = String(payload.source_data ?? '')
    const isCamera =
      name.includes('摄像头') || source.toLowerCase().includes('primitive:camera')
    setPendingFocusEditor(isCamera ? 'openmv' : 'stm32')
  }

  const runSceneAction = async (action: 'save' | 'load' | 'remove' | 'import') => {
    if (!sceneEditorRef.current) throw new Error('场景编辑器未就绪')
    if (action === 'import') {
      sceneEditorRef.current.openImportDialog()
      return
    }
    if (action === 'remove') {
      sceneEditorRef.current.removeSelectedObject()
      return
    }
    if (action === 'save') {
      await sceneEditorRef.current.saveScene()
      return
    }
    await sceneEditorRef.current.loadScene()
  }

  const renderSidebarPanel = () => {
    if (activeNav === 'assets') {
      const currentAssets = getAssetItems(activeAssetKind)
      const selectedAsset = activeAssetId ? currentAssets.find((item) => item.id === activeAssetId) : null
      return (
        <section className="card sidebar-card">
          <h3>配件工作区</h3>
          <p className="muted">流程：先放硬件主体（底盘），再挂载摄像头/主控等组件，运行调试才会出现对应编辑区。</p>

          <details className="panel-section" open>
            <summary className="panel-summary">硬件主体</summary>
            <div className="row">
              <select value={hardwareBase} onChange={(e) => setHardwareBase(e.target.value as HardwareBase)}>
                <option value="car">主体：小车</option>
                <option value="robot">主体：机器人</option>
              </select>
              <button onClick={() => runAction(async () => applyHardwareBase(hardwareBase))}>应用主体</button>
              <button onClick={() => setActiveNav('scene')}>切到场景</button>
              <button onClick={() => runAction(async () => runSceneAction('remove'))}>删除场景选中</button>
            </div>
          </details>

          <details className="panel-section" open>
            <summary className="panel-summary">选择与配置</summary>
            <div className="row">
              <select
                value={activeAssetKind}
                onChange={(e) => {
                  const nextKind = e.target.value as AssetKind
                  loadAssetToEditor(nextKind, null)
                }}
              >
                <option value="part">配件</option>
                <option value="device">设备</option>
                <option value="plugin">插件</option>
              </select>
              <select
                value={activeAssetId ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value ? Number(e.target.value) : null
                  loadAssetToEditor(activeAssetKind, nextId)
                }}
              >
                <option value="">选择要配置的对象</option>
                {currentAssets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {String(item.name ?? `对象#${item.id}`)}
                  </option>
                ))}
              </select>
            </div>
            <input value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="名称" />
            <textarea
              value={assetMetaJson}
              onChange={(e) => setAssetMetaJson(e.target.value)}
              rows={8}
              placeholder="配置JSON"
            />
            <div className="row">
              <button onClick={() => runAction(saveAssetConfig)}>保存配置</button>
              <button onClick={() => runAction(deleteAsset)} disabled={activeAssetId == null}>
                删除对象
              </button>
            </div>
          </details>

          <details className="panel-section" open>
            <summary className="panel-summary">加入场景 / 挂载</summary>
            <div className="row">
              <button
                onClick={() =>
                  runAction(async () => {
                    const name = (assetName.trim() || selectedAsset?.name || '').toString()
                    if (!name.trim()) {
                      reportProblem('请先选择一个对象或填写名称')
                      return
                    }
                    const assetRef =
                      activeAssetId != null ? ({ kind: activeAssetKind, id: activeAssetId } as const) : null
                    sceneEditorRef.current?.addRootPrimitive({ name, assetRef })
                    setActiveNav('scene')
                  })
                }
              >
                加入场景
              </button>
              <select
                value={attachPrimitiveKind}
                onChange={(e) => setAttachPrimitiveKind(e.target.value as 'wheel' | 'camera' | 'controller' | 'cube')}
              >
                <option value="wheel">组件类型：轮子</option>
                <option value="camera">组件类型：摄像头</option>
                <option value="controller">组件类型：主控(STM32)</option>
                <option value="cube">组件类型：通用</option>
              </select>
              <select value={attachAnchor} onChange={(e) => setAttachAnchor(e.target.value)}>
                <option value="wheel_fl">挂点：wheel_fl</option>
                <option value="wheel_fr">挂点：wheel_fr</option>
                <option value="wheel_rl">挂点：wheel_rl</option>
                <option value="wheel_rr">挂点：wheel_rr</option>
                <option value="camera_front">挂点：camera_front</option>
                <option value="origin">挂点：origin</option>
              </select>
              <button
                onClick={() =>
                  runAction(async () => {
                    const selected = sceneEditorRef.current?.getSelectedSummary()
                    if (!selected) {
                      reportProblem('请先在场景里选中一个底座/底盘对象，再进行挂载')
                      return
                    }
                    const name = (assetName.trim() || selectedAsset?.name || '').toString()
                    const finalName =
                      name.trim() ||
                      (attachPrimitiveKind === 'wheel'
                        ? '轮子'
                        : attachPrimitiveKind === 'camera'
                          ? '摄像头'
                          : attachPrimitiveKind === 'controller'
                            ? '主控(STM32)'
                            : '组件')
                    const assetRef =
                      activeAssetId != null ? ({ kind: activeAssetKind, id: activeAssetId } as const) : null
                    sceneEditorRef.current?.attachPrimitiveToSelected({
                      name: finalName,
                      primitiveKind: attachPrimitiveKind,
                      parentAnchor: attachAnchor,
                      assetRef,
                    })
                    setActiveNav('scene')
                  })
                }
              >
                挂载到选中对象
              </button>
            </div>
            <p className="muted">挂载提示：先去“场景”里选中底盘，再回来点“挂载到选中对象”。</p>
          </details>

          <details className="panel-section">
            <summary className="panel-summary">快速创建</summary>
            <div className="row">
              <button onClick={() => runAction(createPart)}>新增配件</button>
              <button onClick={() => runAction(createDevice)}>新增设备</button>
              <button onClick={() => runAction(createPlugin)}>新增插件</button>
            </div>
            <p className="muted">
              统计：配件 {parts.length} / 设备 {devices.length} / 插件 {plugins.length}
            </p>
          </details>
        </section>
      )
    }

    if (activeNav === 'sim') {
      const sessionId = String(carSession?.id ?? carSessionId ?? '')
      const hasSession = !!sessionId.trim()
      return (
        <section className="card sidebar-card">
          <h3>仿真与可视化</h3>
          <p className="muted">
            这里负责“跑起来 + 看得见”。会话产生位姿后，可勾选“自动同步到场景”让底盘在 3D 中运动，并渲染轨迹小点。
          </p>

          <details className="panel-section" open>
            <summary className="panel-summary">小车会话</summary>
            <div className="row">
              <button onClick={() => runAction(startCarSim)} disabled={!activeProjectId}>
                启动会话
              </button>
              <button onClick={() => runAction(stopCarSim)} disabled={!hasSession}>
                停止会话
              </button>
              <button onClick={() => runAction(async () => stepCarSim(1))} disabled={!hasSession}>
                步进1次
              </button>
              <button onClick={() => runAction(async () => stepCarSim(10))} disabled={!hasSession}>
                步进10次
              </button>
            </div>
            <div className="row">
              <input value={carSessionId} onChange={(e) => setCarSessionId(e.target.value)} placeholder="会话ID" />
              <button onClick={() => runAction(loadCarSim)} disabled={!carSessionId.trim()}>
                读取会话
              </button>
            </div>
            {carSession ? (
              <>
                <p className="muted">
                  tick {carSession.tick} / x {carSession.pose.x_mm} / y {carSession.pose.y_mm} / heading{' '}
                  {carSession.pose.heading_rad}
                </p>
                <p className="muted">
                  pwm L {carSession.pwm.left} / R {carSession.pwm.right}
                </p>
                {carSession.openmv_error ? <p className="error">{carSession.openmv_error}</p> : null}
                {carSession.stm32_error ? <p className="error">{carSession.stm32_error}</p> : null}
                <ul>
                  {carSession.logs.slice(-5).map((log, idx) => (
                    <li key={idx}>{log}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted">当前无会话。</p>
            )}
          </details>

          <details className="panel-section" open>
            <summary className="panel-summary">目标与场景对象</summary>
            <div className="row">
              <input value={targetXmm} onChange={(e) => setTargetXmm(e.target.value)} placeholder="目标X(mm)" />
              <input value={targetYmm} onChange={(e) => setTargetYmm(e.target.value)} placeholder="目标Y(mm)" />
              <button onClick={() => runAction(setCarTarget)} disabled={!hasSession}>
                设置目标
              </button>
              <button
                onClick={() =>
                  runAction(async () => {
                    const removed = sceneEditorRef.current?.removeObjectByNameIncludes(['目标物体', '目标点', 'car-target'])
                    if (!removed) {
                      reportProblem('未找到目标物体')
                      return
                    }
                  })
                }
              >
                删除目标物体
              </button>
              <button onClick={() => runAction(async () => runSceneAction('remove'))}>删除场景选中</button>
            </div>
            <p className="muted">“设置目标”会同步更新会话目标，并让目标物体在场景中缓慢移动。</p>
          </details>

          <details className="panel-section" open>
            <summary className="panel-summary">同步与查看</summary>
            <div className="row">
              <button onClick={() => setActiveNav('scene')}>切到场景查看</button>
              <label className="inline-toggle">
                <input
                  type="checkbox"
                  checked={autoSyncCarPose}
                  onChange={(e) => setAutoSyncCarPose(e.target.checked)}
                />
                自动同步到场景
              </label>
            </div>
          </details>

          <details className="panel-section">
            <summary className="panel-summary">任务记录</summary>
            <div className="row">
              <button onClick={() => runAction(startSimulation)} disabled={!activeProjectId}>
                启动任务
              </button>
              <button onClick={() => runAction(stopSimulation)} disabled={!activeProjectId}>
                停止当前项目
              </button>
            </div>
            <div className="row">
              <select value={simulationStatusFilter} onChange={(e) => setSimulationStatusFilter(e.target.value)}>
                <option value="">全部状态</option>
                <option value="running">running</option>
                <option value="stopped">stopped</option>
                <option value="pending">pending</option>
              </select>
              <input
                value={simulationProjectFilter}
                onChange={(e) => setSimulationProjectFilter(e.target.value)}
                placeholder="按项目ID筛选"
              />
            </div>
            <div className="row">
              <button onClick={() => runAction(filterSimulations)}>筛选</button>
              <button onClick={() => runAction(loadSimulationHistoryStats)}>统计</button>
              <button onClick={exportSimulationCsv}>导出CSV</button>
            </div>
            <ul>
              {simulations.slice(0, 6).map((item) => (
                <li key={item.id}>
                  #{item.id} / {item.status ?? 'unknown'}
                  <button className="inline-btn" onClick={() => runAction(async () => loadSimulationDetail(item.id))}>
                    详情
                  </button>
                </li>
              ))}
            </ul>
            {simulationDetail ? (
              <p className="muted">
                详情：#{simulationDetail.id} / {simulationDetail.status ?? '-'} / fps {String(simulationDetail.fps ?? '-')}
              </p>
            ) : null}
            {historyStats ? (
              <p className="muted">
                统计：count {String(historyStats.count ?? 0)} / avg_fps {String(historyStats.avg_fps ?? 0)}
              </p>
            ) : null}
          </details>
        </section>
      )
    }

    if (activeNav === 'debug') {
      const hasAnyModule = !!(codeModules.openmv || codeModules.stm32)
      return (
        <section className="card sidebar-card">
          <h3>运行调试（与场景关联）</h3>
          {!hasAnyModule ? (
            <div className="panel-section">
              <p className="muted">
                当前场景还没有可编程组件。去“配件”里把“摄像头”或“主控(STM32)”挂到硬件主体后，这里才会出现对应编辑区。
              </p>
              <div className="row">
                <button onClick={() => setActiveNav('assets')}>去挂载配件</button>
                <button onClick={() => setActiveNav('scene')}>去场景</button>
              </div>
            </div>
          ) : null}
          {codeModules.openmv ? (
            <>
              <div className="row">
                <strong>OpenMV 代码</strong>
                {!openmvCode.trim() ? (
                  <button onClick={() => setOpenmvCode(openmvCodeEmptyTemplate)}>插入模板</button>
                ) : null}
              </div>
              <textarea
                ref={openmvEditorRef}
                value={openmvCode}
                onChange={(e) => setOpenmvCode(e.target.value)}
                placeholder="在这里编写 openmv_step(input)"
                rows={6}
              />
            </>
          ) : null}
          {codeModules.stm32 ? (
            <>
              <div className="row">
                <strong>STM32 逻辑代码</strong>
                {!stm32Code.trim() ? (
                  <button onClick={() => setStm32Code(stm32CodeEmptyTemplate)}>插入模板</button>
                ) : null}
              </div>
              <textarea
                ref={stm32EditorRef}
                value={stm32Code}
                onChange={(e) => setStm32Code(e.target.value)}
                placeholder="在这里编写 stm32_step(input)"
                rows={6}
              />
            </>
          ) : null}
          <div className="row">
            <button onClick={() => runAction(checkBuild)} disabled={!hasAnyModule}>
              编译检查
            </button>
            <button onClick={() => setActiveNav('sim')}>去仿真面板运行</button>
          </div>
        </section>
      )
    }

    if (activeNav === 'system') {
      return (
        <section className="card sidebar-card">
          <h3>系统与事件</h3>
          <p>状态：{status}</p>
          <div className="row">
            <button onClick={() => runAction(async () => runSceneAction('remove'))}>删除场景选中</button>
          </div>
          <p>目标 FPS：{String(systemStatus.simulation_fps_target ?? '-')}</p>
          <p>目标传感器延迟：{String(systemStatus.sensor_latency_target_ms ?? '-')} ms</p>
          <ul>
            {roadmap.map((item, index) => (
              <li key={index}>
                {String(item.stage)} / {String(item.duration)}
              </li>
            ))}
          </ul>
          <p>实时事件：</p>
          <ul>
            {events.length === 0 ? <li>暂无事件</li> : null}
            {events.map((evt, index) => (
              <li key={index}>
                {evt.event}
                {evt.message ? ` - ${evt.message}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )
    }

    return (
      <section className="card sidebar-card">
        <h3>场景</h3>
        <p className="muted">
          当前项目：{activeProjectId ?? '未选择'} / 单位：毫米(mm) / 模式：
          {sceneToolMode === 'translate' ? '移动' : sceneToolMode === 'rotate' ? '旋转' : '缩放'}
        </p>

        <details className="panel-section" open>
          <summary className="panel-summary">创建与导入</summary>
          <div className="row">
            <button onClick={() => runAction(async () => runSceneAction('import'))}>导入GLB/GLTF</button>
            <button onClick={() => runAction(async () => sceneEditorRef.current?.addPrimitiveCube('小车底盘'))}>
              添加小车底盘
            </button>
            <button onClick={() => runAction(async () => sceneEditorRef.current?.addPrimitiveCube('机器人底盘'))}>
              添加机器人底盘
            </button>
            <button onClick={() => setActiveNav('assets')}>去配件挂载</button>
          </div>
        </details>

        <details className="panel-section" open>
          <summary className="panel-summary">编辑</summary>
          <div className="row">
            <button onClick={() => applySceneMode('translate')} disabled={sceneToolMode === 'translate'}>
              移动
            </button>
            <button onClick={() => applySceneMode('rotate')} disabled={sceneToolMode === 'rotate'}>
              旋转
            </button>
            <button onClick={() => applySceneMode('scale')} disabled={sceneToolMode === 'scale'}>
              缩放
            </button>
            <select value={sceneGlowColor} onChange={(e) => applySceneGlow(e.target.value as SceneGlowColor)}>
              <option value="red">高亮-红色</option>
              <option value="blue">高亮-蓝色</option>
              <option value="yellow">高亮-黄色</option>
            </select>
            <button onClick={() => runAction(async () => runSceneAction('remove'))}>删除选中</button>
          </div>
        </details>

        <details className="panel-section">
          <summary className="panel-summary">保存与读取</summary>
          <div className="row">
            <button onClick={() => runAction(async () => runSceneAction('save'))} disabled={!activeProjectId}>
              保存场景
            </button>
            <button onClick={() => runAction(async () => runSceneAction('load'))} disabled={!activeProjectId}>
              读取场景
            </button>
          </div>
        </details>
      </section>
    )
  }

  const renderAuthGate = () => {
    return (
      <section className="auth-screen">
        <div className="auth-header">
          <h1>AetherSimIDE</h1>
          <p>请先登录、注册，或使用游客模式进入</p>
        </div>
        <div className="auth-grid">
          <article
            className={entryMode === 'login' ? 'auth-card active' : 'auth-card'}
            onClick={() => setEntryMode('login')}
          >
            <h3>登录</h3>
            <p>已有账号直接进入</p>
          </article>
          <article
            className={entryMode === 'register' ? 'auth-card active' : 'auth-card'}
            onClick={() => setEntryMode('register')}
          >
            <h3>注册</h3>
            <p>新用户先创建账号</p>
          </article>
        </div>
        <div className="auth-form card">
          <div className="row">
            <input
              value={authUsername}
              onChange={(e) => setAuthUsername(e.target.value)}
              placeholder="用户名"
            />
            <input
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              placeholder="密码"
              type="password"
            />
          </div>
          <div className="row">
            {entryMode === 'login' ? (
              <button onClick={() => runAction(handleLogin)}>登录进入</button>
            ) : (
              <button onClick={() => runAction(handleRegister)}>注册并进入</button>
            )}
          </div>
        </div>
        <button className="guest-entry" onClick={() => runAction(enterAsGuest)}>
          游客模式 {'->'}
        </button>
      </section>
    )
  }

  const renderProjectPicker = () => {
    const keyword = projectQuery.trim().toLowerCase()
    const matchedProjects = keyword
      ? projects.filter((project) => {
          const name = String(project.name ?? '').toLowerCase()
          const idText = String(project.id)
          return name.includes(keyword) || idText.includes(keyword)
        })
      : projects

    const onProjectQueryChange = (value: string) => {
      setProjectQuery(value)
      const normalized = value.trim().toLowerCase()
      if (!normalized) return
      const exactMatch = projects.find((project) => {
        const name = String(project.name ?? '').toLowerCase()
        const idText = String(project.id).toLowerCase()
        return name === normalized || idText === normalized
      })
      if (exactMatch) setActiveProjectId(Number(exactMatch.id))
    }

    return (
      <section className="project-pick-screen">
        <div className="pick-header">
          <h2>选择项目</h2>
          <p>当前身份：{authDisplayName}</p>
        </div>
        <div className="row pick-actions">
          <input
            className="project-search-input"
            list="project-options"
            value={projectQuery}
            onChange={(e) => onProjectQueryChange(e.target.value)}
            placeholder="输入项目名称或ID进行匹配"
          />
          <datalist id="project-options">
            {projects.map((project) => (
              <option
                key={project.id}
                value={String(project.name ?? `项目#${project.id}`)}
                label={`ID #${String(project.id)}`}
              />
            ))}
          </datalist>
          <button onClick={() => setShowCreateProjectDialog(true)}>新建项目</button>
          <button onClick={() => runAction(enterWorkspace)}>进入主界面</button>
        </div>
        <div className="pick-list card">
          <div className="pick-list-head">
            <h3>可用项目</h3>
            <span className="pick-count">{matchedProjects.length} / {projects.length} 个项目</span>
          </div>
          {projects.length === 0 ? <p className="pick-empty">暂无项目，请先新建项目。</p> : null}
          {projects.length > 0 && matchedProjects.length === 0 ? (
            <p className="pick-empty">没有匹配到项目，请换一个关键词。</p>
          ) : null}
          <ul className="pick-project-list">
            {matchedProjects.map((project) => {
              const isActive = Number(project.id) === activeProjectId
              return (
                <li
                  key={project.id}
                  className={isActive ? 'pick-project-item active' : 'pick-project-item'}
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveProjectId(Number(project.id))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setActiveProjectId(Number(project.id))
                    }
                  }}
                >
                  <div className="pick-project-main">
                    <strong>{String(project.name ?? `项目#${project.id}`)}</strong>
                    <small>ID #{String(project.id)}</small>
                  </div>
                  <button
                    className={isActive ? 'inline-btn active-project-btn' : 'inline-btn'}
                    onClick={(e) => {
                      e.stopPropagation()
                      setActiveProjectId(Number(project.id))
                    }}
                  >
                    {isActive ? '已选择' : '选择'}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </section>
    )
  }

  return (
    <div className="app-root">
      {bootStep === 'auth' ? renderAuthGate() : null}
      {bootStep === 'pick-project' ? renderProjectPicker() : null}
      {bootStep === 'workspace' ? (
        <>
      <header className="app-header">
        <div className="app-brand">AetherSimIDE</div>
        <button className="help-btn" onClick={() => setShowHelp(true)} title="如何使用">
          ?
        </button>
      </header>

      <main className={activityBarCollapsed ? 'ide-shell activity-collapsed' : 'ide-shell'}>
        <aside className={activityBarCollapsed ? 'activity-bar collapsed' : 'activity-bar'}>
        <button
          className={activeNav === 'scene' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setActiveNav('scene')}
        >
          场景
        </button>
        <button
          className={activeNav === 'assets' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setActiveNav('assets')}
        >
          配件
        </button>
        <button
          className={activeNav === 'sim' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setActiveNav('sim')}
        >
          仿真
        </button>
        <button
          className={activeNav === 'debug' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setActiveNav('debug')}
        >
          运行调试
        </button>
        <button
          className={activeNav === 'system' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setActiveNav('system')}
        >
          系统
        </button>
        <button className="nav-toggle-btn" onClick={() => setActivityBarCollapsed((prev) => !prev)}>
          {activityBarCollapsed ? '>>' : '<<'}
        </button>
      </aside>

      <section className="workbench">
        <header className="topbar">
          <div className="topbar-title">{navTitleMap[activeNav]} 工作区</div>
          <div className="topbar-actions">
            <button onClick={() => setShowCreateProjectDialog(true)}>新建项目</button>
            <button onClick={() => runAction(refreshAll)}>刷新</button>
            <button onClick={() => runAction(startSimulation)}>运行</button>
            <button onClick={() => runAction(stopSimulation)}>停止</button>
          </div>
        </header>

        <div className="workbench-body">
          <section className="editor-pane">
            <SceneEditor
              ref={sceneEditorRef}
              projectId={activeProjectId}
              activeUserConfigId={activeUserConfigId}
              refreshToken={sceneRefreshToken}
              onError={(message) => reportProblem(message)}
              onCodeModulesChange={(payload) => setCodeModules(payload)}
              onRequestEditCode={(payload) =>
                requestEditCodeForObject({ id: payload.id, name: payload.name, source_data: payload.source_data })
              }
            />
          </section>
          <aside className="side-pane">{renderSidebarPanel()}</aside>
        </div>

        <section className={bottomPanelCollapsed ? 'bottom-panel collapsed' : 'bottom-panel'}>
          <div className="bottom-panel-header">
            <div className="bottom-panel-tabs">
              <button
                className={bottomTab === 'problems' ? 'bottom-tab active' : 'bottom-tab'}
                onClick={() => setBottomTab('problems')}
              >
                问题 {problems.length}
              </button>
              <button
                className={bottomTab === 'events' ? 'bottom-tab active' : 'bottom-tab'}
                onClick={() => setBottomTab('events')}
              >
                事件 {events.length}
              </button>
            </div>
            <div className="bottom-panel-actions">
              {error ? <span className="bottom-panel-hint">最新错误：{error}</span> : null}
              <button onClick={() => setBottomPanelCollapsed((prev) => !prev)}>
                {bottomPanelCollapsed ? '展开' : '收起'}
              </button>
            </div>
          </div>
          {!bottomPanelCollapsed ? (
            <div className="bottom-panel-body">
              {bottomTab === 'problems' ? (
                <ul className="bottom-list">
                  {problems.length === 0 ? <li>暂无问题</li> : null}
                  {problems.map((item) => (
                    <li key={item.id} className="problem-item">
                      <span className="problem-time">{item.at}</span>
                      <span className="problem-msg">{item.message}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="bottom-list">
                  {events.length === 0 ? <li>暂无事件</li> : null}
                  {events.map((evt, index) => (
                    <li key={index} className="event-item">
                      {evt.event}
                      {evt.message ? ` - ${evt.message}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </section>
      </section>
      </main>
        </>
      ) : null}

      {showHelp && bootStep === 'workspace' ? (
        <div className="help-overlay" onClick={() => setShowHelp(false)}>
          <section className="help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="help-head">
              <h3>如何使用 AetherSimIDE</h3>
              <button onClick={() => setShowHelp(false)}>关闭</button>
            </div>
            <ul>
              <li>左侧导航切换模块：场景、配件、仿真、运行调试、系统。</li>
              <li>主区默认是 3D 场景编辑器，可导入 GLB/GLTF 并保存场景。</li>
              <li>场景侧栏可进行项目切换、导入导出与权限用户设置。</li>
              <li>运行调试页可编写 OpenMV/STM32 逻辑并启动小车会话步进调试。</li>
              <li>顶部“运行/停止”用于通用仿真任务控制。</li>
            </ul>
          </section>
        </div>
      ) : null}

      {showCreateProjectDialog ? (
        <div className="help-overlay" onClick={() => setShowCreateProjectDialog(false)}>
          <section className="help-modal project-wizard" onClick={(e) => e.stopPropagation()}>
            <div className="help-head">
              <h3>创建项目</h3>
              <button onClick={() => setShowCreateProjectDialog(false)}>关闭</button>
            </div>
            <div className="row">
              <input
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                placeholder="输入项目名称"
              />
            </div>
            <div className="wizard-types">
              <button
                className={newProjectType === 'empty' ? 'wizard-type active' : 'wizard-type'}
                onClick={() => setNewProjectType('empty')}
              >
                空项目
              </button>
              <button
                className={newProjectType === 'robot' ? 'wizard-type active' : 'wizard-type'}
                onClick={() => setNewProjectType('robot')}
              >
                机器人项目
              </button>
              <button
                className={newProjectType === 'car' ? 'wizard-type active' : 'wizard-type'}
                onClick={() => setNewProjectType('car')}
              >
                小车项目
              </button>
            </div>
            <div className="wizard-hint">
              {newProjectType === 'empty' ? (
                <p>空项目：仅创建项目骨架，直接进入场景编辑。</p>
              ) : null}
              {newProjectType === 'robot' ? (
                <p>机器人项目：自动创建默认机器人硬件配件与 OpenMV/STM32 代码模板。</p>
              ) : null}
              {newProjectType === 'car' ? (
                <p>小车项目：自动创建摄像头、主控、电机/传感器模块和默认代码模板。</p>
              ) : null}
            </div>
            <div className="row">
              <button onClick={() => runAction(createProjectByTemplate)}>创建并进入</button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  )
}

export default App
