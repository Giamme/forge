// forge-ui's stage modules (ui/forge_ui/static), which the Run map loads as they are: their types, as far
// as the app calls them. scene3d.js documents each call.
declare module '@forge-ui-static/scene3d.js' {
  export type StageMode = 'plan' | 'exec'
  // What is picked on the stage: a task, an attempt or a part of one; the app reads kind and id.
  export interface StageSelection {
    kind: string
    id?: string
    [key: string]: unknown
  }
  export interface StageCallbacks {
    // nothing lies behind the stage that the wheel would scroll: it zooms from the start, not only after a press
    alone?: boolean
    // how the page writes from when to when an attempt ran, in seconds since the epoch; no end: it runs now
    between?: (from: number, to: number | null) => string
    onSelect?: (selection: StageSelection | null) => void
    onMode?: (mode: StageMode) => void
    onOpenRun?: (key: string) => void
    onBack?: () => void
    cloud?: CloudCallbacks
  }
  // What the stage draws (scene3d.js st.layers), each on unless set off.
  export interface StageLayers {
    cables: boolean
    beads: boolean
    lamps: boolean
    roof: boolean
    labels: boolean
    beacons: boolean
    finish: boolean
    districts: boolean
    halos: boolean
    route: boolean
  }
  // How the blocks are sized and coloured, and the marks over the plate (scene3d.js st.overlay).
  export interface StageOverlay {
    height: 'none' | 'duration' | 'tokens' | 'attempts'
    color: 'status' | 'model' | 'duration' | 'tokens'
    critical: boolean
    arcs: boolean
    ghosts: boolean
  }
  export interface Stage {
    showRun(run: unknown, options?: { mode?: StageMode; sel?: StageSelection | null }): void
    update(run: unknown): void
    setMode(mode: StageMode): void
    select(selection: StageSelection | null, options?: { frame?: boolean }): void
    // seconds since the epoch: the run as it was then; null: as it is now
    setReplay(at: number | null): void
    // every review's findings of the run shown (GET /api/runs/<key>/findings): a mark per finding
    setFindings(findings: unknown): void
    setLayers(layers: Partial<StageLayers>): void
    setOverlay(overlay: Partial<StageOverlay>): void
    reframe(duration?: number): void
    dispose(): void
    readonly mode: StageMode
    // the run cloud (cloud3d.js), on the same engine
    showCloud(runs: unknown[], options?: CloudOptions): CloudCounts
    readonly cloud: Cloud | null
  }

  // The run cloud: every run in 3D, by project, in one of five layouts (cloudmodel.js LAYOUTS).
  export type CloudLayout = 'helix' | 'sphere' | 'galaxy' | 'timeline' | 'constellation'
  export type CloudShape = 'blocks' | 'orbs'
  export interface CloudCallbacks {
    // how a run stands, for its colour and its label: a status of a task, and a word. forge-ui's own where there is none
    standing?: (run: unknown) => [status: string, word: string]
    onSelect?: (key: string | null) => void
    onFocus?: (project: string | null) => void
    onOpenRun?: (key: string) => void
    onMoved?: (key: string) => void
    onLayout?: (layout: CloudLayout) => void
    onShape?: (shape: CloudShape) => void
  }
  // Pixels the page's overlays cover on each side, kept clear when the cloud frames its runs. Where a list is taken, the
  // cloud stands by the one that shows it largest: beside what lies in a corner, or above it.
  export interface CloudInsets {
    l: number
    r: number
    t: number
    b: number
  }
  export interface CloudOptions {
    layout?: CloudLayout
    shape?: CloudShape
    sel?: string | null
    focus?: string | null
    inset?: CloudInsets | CloudInsets[] | null
  }
  export interface CloudCounts {
    visible: number
    total: number
    projects: number
    layout: CloudLayout
    shape: CloudShape
  }
  export interface Cloud {
    update(runs: unknown[], options?: { frame?: boolean }): CloudCounts
    setLayout(layout: CloudLayout): void
    setShape(shape: CloudShape): void
    select(key: string | null): void
    focusProject(project: string | null): void
    focusRun(key: string): void
    resetView(): void
    setInsets(inset: CloudInsets | CloudInsets[] | null): void
    pinnedCount(): number
    isPinned(key: string): boolean
    // puts moved runs back (every one of the layout, or one run) and returns what undoes it
    resetPositions(scope?: 'layout' | 'run', key?: string | null): () => void
    exportPositions(): unknown
    importPositions(file: unknown): { ok: boolean; count?: number; unknown?: number; errors: string[] }
    counts(): CloudCounts
    readonly layout: CloudLayout
    readonly shape: CloudShape
    readonly focus: string | null
  }
  export function createStage(host: HTMLElement, callbacks?: StageCallbacks): Promise<Stage>
}

// Plain scripts that set window.ForgeRunModel, window.ForgeCloudModel and window.ForgeIcons as they load.
declare module '@forge-ui-static/runmodel.js'
declare module '@forge-ui-static/cloudmodel.js'
declare module '@forge-ui-static/icons.js'
// forge-ui's pure modules the library and review panels use (src/lib/forge-ui.ts loads them; src/lib/models.ts,
// skills.ts, agents.ts, housekeeping.ts, files.ts and verification.ts type what they call).
declare module '@forge-ui-static/modelstats.js'
declare module '@forge-ui-static/skillsview.js'
declare module '@forge-ui-static/agentsview.js'
declare module '@forge-ui-static/worktreesview.js'
declare module '@forge-ui-static/storageview.js'
declare module '@forge-ui-static/files.js'
declare module '@forge-ui-static/verifyview.js'
declare module '@forge-ui-static/checksview.js'
