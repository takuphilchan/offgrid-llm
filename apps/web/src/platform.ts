export type DesktopPaths = { config: string; models: string; data: string };
export type DesktopBackend = { state: 'checking' | 'starting' | 'ready' | 'offline' | 'incompatible' | 'unavailable' | 'error'; url: string; managedByDesktop: boolean; desktopVersion: string; version?: string; revision?: string; uiBuildID?: string; apiVersion?: number; reason?: string; code?: string; bridgeProtocol?: number; compatibilityBasis?: 'declared-contract' | 'reviewed-legacy' };

export type DesktopBridge = {
  workspaceRecoveryProtocol?: number;
  getWorkspaceRecovery?: () => Promise<WorkspaceRecoveryState>;
  startWorkspaceRecovery?: (request:{operation:WorkspaceRecoveryOperation;encryption:WorkspaceRecoveryEncryption}) => Promise<WorkspaceRecoveryState>;
  cancelWorkspaceRecovery?: (request:{id:string}) => Promise<WorkspaceRecoveryState>;
  resumeWorkspaceAfterRecovery?: (request:{id:string}) => Promise<WorkspaceRecoveryState>;
  onWorkspaceRecovery?: (callback:(state:WorkspaceRecoveryState)=>void) => () => void;
  commandWindowProtocol?: number;
  commandMenuLayoutProtocol?: number;
  commandPopupProtocol?: number;
  prepareCommandPopup?: (placement:{x:number;y:number;width:number;height:number;align:'start'|'end';rtl:boolean;panelWidth:number;panelHeight:number}) => Promise<{name:string}>;
  updateCommandPopup?: (name:string,size:{width:number;height:number}) => Promise<void>;
  setCommandPopupFileDialog?: (name:string,open:boolean) => boolean;
  dismissCommandPopup?: (name:string) => Promise<void>;
  onCommandPopupClosed?: (listener:(name:string)=>void) => () => void;
  getCommandZoomFactor?: () => number;
  getCommandWindow?: () => Promise<CommandWindowState>;
  openCommandWindow?: () => Promise<CommandWindowState>;
  expandCommandWindow?: () => Promise<CommandWindowState>;
  dismissCommandWindow?: () => Promise<CommandWindowState>;
  setCommandLayout?: (layout:'input'|'work'|'voice', motion?:{prepared:boolean;reduceMotion:boolean}, menu?:{height:number}) => Promise<CommandWindowState>;
  setTalkIndicator?: (phase:'off'|'listening'|'working'|'speaking'|'transcribing'|'permission'|'checking') => Promise<void>;
  onCommandTransition?: (callback:(request:{id:number})=>void) => () => void;
  acknowledgeCommandTransition?: (request:{id:number;reduceMotion:boolean}) => Promise<void>;
  setCommandShortcut?: (shortcut: string) => Promise<CommandWindowState>;
  onCommandWindow?: (callback: (state: CommandWindowState) => void) => () => void;
  bridgeProtocol?: number;
  terminalProtocol?: number;
  onTerminalContext?: (callback:(context:unknown)=>boolean)=>()=>void;
  openTerminal?: () => Promise<{visible:boolean}>;
  getTerminalStatus?: () => Promise<{available:boolean}>;
  startExecutionWorkspace?: (request:{access:'read'|'edit'|'trusted'}) => Promise<{state:string;resource?:import('./api/client').ExecutionWorkspace}>;
  getExecutionWorkspace?: () => Promise<{state:string;resource?:import('./api/client').ExecutionWorkspace}>;
  stopExecutionWorkspace?: () => Promise<{state:string}>;
  desktopComputerProtocol?: number;
  desktopSessionReuseProtocol?: number;
  desktopSessionPolicyReuseProtocol?: number;
  desktopPolicyPlacementProtocol?: number;
  browserManualProtocol?: number;
  browserTaskBindingProtocol?: number;
  browserTaskHandoffProtocol?: number;
  takeoverComputerAccess?: (request:{session:string})=>Promise<{state:string;code?:string;browserManualProtocol?:number;target?:{id:string;origin:string}}>;
  resumeComputerBrowser?: (request:{workspace:string;runId:string;requestId:string;session:string})=>Promise<{state:string;code?:string;browserManualProtocol?:number;target?:{id:string;origin:string}}>;
    browserSessionGrantProtocol?: number;
    getBrowserSessionAccess?: ()=>Promise<{enabled:boolean;workspace?:string;approvalMode?:'full_task'|'scoped_changes';origins?:string[];networkMode?:'direct'|'trusted-vpn';maxTabs?:number;expiresAt?:number}>;
  prepareBrowserSessionAccess?: (request:{workspace:string;origins:string[];approvalMode:'full_task'|'scoped_changes';networkMode:'direct'|'trusted-vpn'})=>Promise<{enabled:boolean;workspace?:string;origins?:string[]}>;
    enableDesktopAccess?: (request:{workspace:string})=>Promise<{enabled:boolean;workspace?:string}>;
  chooseDesktopPolicy?: (request:{workspace:string;mode:''|'ask_every_time'|'scoped_changes'|'full_task';x:number;y:number;placement?:'above'|'below';width?:number;maxHeight?:number})=>Promise<{choice:'ask_every_time'|'scoped_changes'|'full_task'|'settings'|'dismissed'|'busy'|'existing'|'task';enabled:boolean;workspace?:string;reused?:boolean;approvalMode?:'ask_every_time'|'scoped_changes'|'full_task'}>;
  getDesktopAccess?: ()=>Promise<{enabled:boolean;workspace?:string}>;
  startComputerDesktop?: (request:{workspace:string;runId:string;requestId:string;reuseOnly?:true}) => Promise<{state:string;target?:{id:string;origin:string;scope?:string};code?:string}>;
  discoverComputerApps?: (request:{workspace:string;requestId?:string}) => Promise<{state:string;targets?:{id:string;title:string;driver:string}[];code?:string}>;
  startComputerApp?: (request:{workspace:string;requestId?:string;target:string;approvalMode:'ask_every_time'|'scoped_changes'|'full_task'}) => Promise<{state:string;target?:{id:string;origin:string};code?:string}>;
  listComputerApplications?: () => Promise<{state:string;targets?:{id:string;title:string;driver:string}[];code?:string}>;
  launchComputerApplication?: (request:{id:string}) => Promise<{id:string;title:string;driver:string;code?:string}>;
    getComputerStatus?: () => Promise<{state:string; active?:boolean; reviewingPolicy?:boolean; code?:string; installed:boolean; browserManualProtocol?:number; targets?:{id:string;title:string;driver:string}[]; target?:{id:string;origin:string;scope?:string}}>;
    onComputerStatusChanged?: (callback:()=>void)=>()=>void;
    startComputerBrowser?: (request:{origin:string;additionalOrigins?:string[];workspace:string;requestId?:string;runId?:string;previousSession?:string;reuseOnly?:true;networkMode?:'direct'|'trusted-vpn';uploadGrant?:string;approvalMode:'ask_every_time'|'scoped_changes'|'full_task'}) => Promise<{state:string;code?:string;target?:{id:string;origin:string}}>;
  selectComputerUpload?: () => Promise<{id:string;name:string;size:number;sha256:string}|null>;
  stopComputerBrowser?: () => Promise<{state:string;code?:string}>;
  stopComputerAccess?: (request:{requestId:string}|{session:string}) => Promise<{state:string;code?:string}>;
  isDesktop: true;
  presentation?: { locale: string; theme: 'system' | 'dark' | 'light'; appearance?: unknown };
  getPresentation?: () => Promise<{ locale: string; theme: 'system' | 'dark' | 'light'; appearance?: unknown }>;
  setPresentation?: (preferences: { locale: string; theme: 'system' | 'dark' | 'light'; appearance?: unknown }) => Promise<void>;
  platform: string;
  getApiUrl: () => Promise<string>;
  getServerStatus: () => Promise<boolean>;
  getBackendInfo: () => Promise<DesktopBackend>;
  getVersion: () => Promise<string>;
  selectDirectory: () => Promise<string | null>;
  getSystemTheme: () => Promise<'dark' | 'light'>;
  onThemeChange: (callback: (theme: 'dark' | 'light') => void) => () => void;
  getPaths: () => Promise<DesktopPaths>;
};

export type CommandWindowState = { mode: 'full' | 'compact'; shortcut: string; registered: boolean; menuPlacement?: {edge:'above'|'below';reserve:number} };

export type WorkspaceRecoveryOperation = 'backup'|'verify'|'restore';
export type WorkspaceRecoveryEncryption = 'recipient'|'passphrase'|'legacy';
export type WorkspaceRecoveryPhase = 'idle'|'selecting'|'confirming'|'stopping'|'running'|'succeeded'|'cancelled'|'failed'|'uncertain'|'resuming';
export type WorkspaceRecoveryState = {
  version:1; revision:number; available:boolean; phase:WorkspaceRecoveryPhase; active:boolean; serviceStopped:boolean; canResume:boolean;
  id?:string; operation?:WorkspaceRecoveryOperation; encryption?:WorkspaceRecoveryEncryption; code?:string;
  result?:{files:number;bytes:number;application_version:string;encryption:'none'|'age-v1';authenticated:boolean;published:boolean;database_checked:boolean};
  retainedPaths?:{path:string;directory:boolean;contains_plaintext:boolean}[];
};

declare global {
  interface Window {
    electron?: DesktopBridge;
  }
}
