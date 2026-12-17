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
    onSelect?: (selection: StageSelection | null) => void
    onMode?: (mode: StageMode) => void
    onOpenRun?: (key: string) => void
    onBack?: () => void
  }
  export interface Stage {
    showRun(run: unknown, options?: { mode?: StageMode; sel?: StageSelection | null }): void
    update(run: unknown): void
    setMode(mode: StageMode): void
    select(selection: StageSelection | null, options?: { frame?: boolean }): void
    setReplay(at: number | null): void
    reframe(duration?: number): void
    dispose(): void
    readonly mode: StageMode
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
