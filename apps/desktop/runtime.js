// One lifecycle owner. Renderer navigation and status reads never start probes
// or spawn additional services. Reconnection only probes the selected endpoint.
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { inspectBackend } = require('./backend');

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

class DesktopRuntime extends EventEmitter {
  constructor(options) {
    super();
    this.options = { inspect: inspectBackend, spawn, fs, availablePort, timeoutMs: 30000, retryMs: 250, reconnectMs: 5000, ...options };
    this.startupClock = options.startupClock ?? {
      now: () => Math.floor(performance.now()),
      wait: (ms, signal) => delay(ms, undefined, {signal})
    };
    this.url = options.url;
    this.workspace = options.workspace;
    this.child = null;
    this.pending = null;
    this.closing = false;
    this.state = { state: 'checking', url: this.url, desktopVersion: options.version, managedByDesktop: false, workspaceMode: 'default', elapsedMs: 0 };
  }

  snapshot() { return { ...this.state, url: this.url, managedByDesktop: Boolean(this.child) }; }

  publish(update) {
    this.state = { ...this.state, ...update, elapsedMs: this.started === undefined ? 0 : this.startupClock.now() - this.started };
    this.emit('status', this.snapshot());
    return this.snapshot();
  }

  async accept(result) {
    const identity = result.state === 'ready' ? JSON.stringify([this.url, result.workspaceID, result.uiBuildID, result.bridgeProtocol]) : null;
    if (this.acceptedIdentity && identity !== this.acceptedIdentity) {
      // Keep the bridge unavailable until local dispatch has been revoked.
      await this.options.onIdentityChange?.();
    }
    if (this.closing) return this.snapshot();
    this.acceptedIdentity = identity;
    if (identity && !this.child) {
      this.externalAttached = true;
      if (this.state.workspaceMode !== 'isolated' && this.options.attachments) {
        try { await this.options.attachments.save(this.url); }
        catch { return this.publish({state:'error', reason:'The external workspace connection could not be remembered. Check desktop settings storage and retry; no replacement workspace was started.'}); }
        if (this.closing) return this.snapshot();
      }
    }
    return this.publish({ autoReconnect: false, ...result });
  }

  connect(isolated = false, background = false) {
    if (this.options.portable) isolated = false;
    if (this.pending) return this.pending;
    if (this.closing || (isolated && this.state.state === 'ready')) return Promise.resolve(this.snapshot());
    // No renderer-supplied paths, commands, or addresses. This explicit action
    // starts a different workspace; it never upgrades/stops the existing one.
    if (isolated && (this.child || !['checking', 'incompatible', 'unavailable', 'error'].includes(this.state.state))) {
      return Promise.resolve(this.snapshot());
    }
    clearTimeout(this.reconnectTimer);
    this.attemptStarted = this.startupClock.now();
    if (!background) this.started = this.attemptStarted;
    this.abort = new AbortController();
    this.pending = this.run(isolated, background).catch(() => {
      if (!this.closing) this.publish({ state: 'error', autoReconnect: false, reason: 'The desktop service could not start. Check that its files and workspace are accessible, then retry.' });
      return this.snapshot();
    }).finally(() => {
      this.pending = null;
      if (!this.closing && this.state.autoReconnect && !this.child && this.state.workspaceMode !== 'isolated') {
        this.reconnectTimer = setTimeout(() => void this.connect(false, true), this.options.reconnectMs);
        this.reconnectTimer.unref?.();
      }
    });
    return this.pending;
  }

  async run(isolated, background) {
    if (!background) this.publish({ state: 'checking', autoReconnect: false, reason: undefined, code: undefined, version: undefined, canOpenBrowser: false, compatibilityBasis: undefined, bridgeProtocol: undefined });
    if (this.options.portable && !this.child && !this.portablePort) {
      this.url = `http://127.0.0.1:${await this.options.availablePort()}`;
      this.portablePort = true;
      this.state.workspaceMode = 'portable';
    }
    if (isolated) {
      this.externalAttached = false;
      this.url = `http://127.0.0.1:${await this.options.availablePort()}`;
      this.workspace = this.options.isolatedWorkspace;
      this.state.workspaceMode = 'isolated';
    }
    if (this.state.workspaceMode !== 'isolated' && this.options.attachments) {
      try { this.externalAttached = (await this.options.attachments.load(this.url)) || this.externalAttached; }
      catch { return this.publish({state:'error', reason:'The saved workspace connection could not be read. Check desktop settings storage and retry; no replacement workspace was started.'}); }
      if (this.closing) return this.snapshot();
    }
    const probe = () => this.options.inspect(this.url, this.options.version, this.options.uiBuildID,
      Math.max(1, Math.min(2000, this.options.timeoutMs - (this.startupClock.now() - this.attemptStarted))), this.abort.signal, this.child ? 'owned' : 'external');
    let result = await probe();
    if (this.closing) return this.snapshot();
    if (this.options.portable && !this.child && result.state !== 'offline') {
      this.portablePort = false;
      return this.publish({state:'unavailable',reason:'The USB workspace address became occupied. Retry to choose another address; no existing service was attached.'});
    }
    if (this.requireFreshOwnedStart && !this.child && result.state !== 'offline') {
      return this.publish({state:'maintenance',reason:'The original workspace cannot resume because its address is occupied or unavailable. No external service was attached.'});
    }
    if (this.state.workspaceMode === 'isolated' && !this.child && result.state !== 'offline') {
      return this.publish({ state: 'unavailable', reason: 'The selected local port is already occupied. Choose Start desktop workspace again to try another port; no existing service was changed.' });
    }
    if (result.state === 'ready') return this.accept(result);
    if (!this.child && this.externalAttached && ['offline', 'unavailable'].includes(result.state)) {
      // Revoke stale local authority before waiting. Never launch a replacement
      // service, restart Docker/WSL, or replay work while an external owner is away.
      if (this.acceptedIdentity) {
        await this.options.onIdentityChange?.();
        this.acceptedIdentity = null;
      }
      if (this.closing) return this.snapshot();
      while (!background && this.startupClock.now() - this.attemptStarted < this.options.timeoutMs) {
        this.publish({ state: 'checking', autoReconnect: true });
        await this.startupClock.wait(this.options.retryMs, this.abort.signal).catch(() => {});
        if (this.closing) return this.snapshot();
        result = await probe();
        if (this.closing) return this.snapshot();
        if (!['offline', 'unavailable'].includes(result.state)) return this.accept(result);
      }
      return this.publish({ state: 'unavailable', autoReconnect: true, code: 'service_unavailable', reason: 'Waiting for the previously connected external service. Connection checks continue automatically; no replacement workspace was started.' });
    }
    if (!this.child && result.state !== 'offline') return this.accept(result);
    if (this.acceptedIdentity) {
      await this.options.onIdentityChange?.();
      this.acceptedIdentity = null;
    }
    if (!this.child) {
      this.publish({ state: 'starting', reason: undefined });
      try { await this.options.fs.access(this.options.binary); }
      catch { return this.publish({ state: 'error', code: 'bundle_inconsistent', reason: 'The bundled OffGrid service is missing or inaccessible. Repair or reinstall the desktop application, then retry.' }); }
      for (const directory of [this.workspace.models, this.workspace.data]) {
        await this.options.fs.mkdir(directory, { recursive: true });
      }
      if (this.closing) return this.snapshot();
      // A parent container/CLI environment must not expose this local child.
      const binaryPin = this.options.ownedStdio ? await (this.options.pinBinary || require('./workspace-maintenance-files').binaryPin)(this.options.binary) : null;
      if (this.closing) return this.snapshot();
      const child = this.options.spawn(this.options.binary, this.options.ownedStdio ? ['serve','--desktop-owned-stdio'] : ['serve'], {
        windowsHide: true, detached: false, stdio: [this.options.ownedStdio ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        env: { ...(this.options.childEnvironment || process.env), OFFGRID_HOST: '127.0.0.1', OFFGRID_PORT: new URL(this.url).port,
          OFFGRID_DATA_DIR: this.workspace.data, OFFGRID_MODELS_DIR: this.workspace.models,
          OFFGRID_UI_DIR: this.options.uiDir }
      });
      this.child = child;
      child.__ownedStdio = this.options.ownedStdio === true;
      child.__binaryPin = binaryPin;
      child.stdin?.on('error',()=>{});
      // Drain pipes without synchronously logging every token/request to the
      // Electron main process or exposing raw model output in startup errors.
      child.stdout?.resume();
      child.stderr?.resume();
      const stopped = (code, signal) => {
        if (this.child !== child) return;
        this.child = null;
        const detail = Number.isInteger(code) ? ` (exit ${code})` : typeof signal === 'string' ? ` (${signal})` : '';
        if (!this.closing) this.publish({ state: 'error', reason: `The desktop service stopped${detail}. Another process may own this workspace, or startup failed. Retry after checking the workspace.` });
      };
      child.once('error', stopped);
      child.once('exit', stopped);
    }
    while (!this.closing && this.child && this.startupClock.now() - this.started < this.options.timeoutMs) {
      result = await probe();
      if (this.closing || !this.child) break;
      if (result.state === 'ready' || result.state === 'incompatible') return this.accept(result);
      this.publish({ state: 'starting' });
      await this.startupClock.wait(this.options.retryMs, this.abort.signal).catch(() => {});
    }
    if (!this.closing && this.child) this.publish({ state: 'unavailable', reason: 'Startup is taking longer than expected. You can retry the connection; the existing startup process will not be duplicated.' });
    return this.snapshot();
  }

  stop(requireDrain = false, expectedChild = null) {
    if (requireDrain && this.stopping && !this.strictDrain) return Promise.reject(Error('service_stop_unconfirmed'));
    if (this.stopping) return this.stopping;
    this.strictDrain = requireDrain;
    this.stopping = this.stopOwned(requireDrain, expectedChild).finally(() => { this.stopping = null;this.strictDrain=false; });
    return this.stopping;
  }

  async stopOwned(requireDrain = false, expectedChild = null) {
    const captured = this.child;
    this.closing = true;
    clearTimeout(this.reconnectTimer);
    this.abort?.abort();
    await this.pending;
    const child = this.child;
    if (requireDrain && (!child || child !== captured || child !== expectedChild || !child.__ownedStdio || !child.stdin)) throw Error('service_stop_unconfirmed');
    if (!child) return;
    await new Promise((resolve, reject) => {
      let timer, acknowledgement;
      const clear = () => { clearTimeout(timer); clearTimeout(acknowledgement); child.removeListener('exit', done); };
      const done = (code, signal) => { clear(); if (this.child === child) this.child = null; if(requireDrain&&(code!==0||signal))reject(Error('service_drain_failed'));else resolve(); };
      const unconfirmed = () => { clear(); reject(Error('service_stop_unconfirmed')); };
      child.once('exit', done);
      timer = setTimeout(() => {
        if(requireDrain){unconfirmed();return;}
        acknowledgement = setTimeout(unconfirmed, this.options.stopAckMs ?? 1000);
        try { child.kill('SIGKILL'); } catch { unconfirmed(); }
      }, requireDrain ? this.options.maintenanceGraceMs ?? 45000 : this.options.stopGraceMs ?? 5000);
      try { if(child.__ownedStdio)child.stdin.end();else child.kill('SIGTERM'); } catch { unconfirmed(); }
    });
  }

  async stopForMaintenance(expectedChild) {
    if(this.state.state!=='ready'||this.pending||this.closing||this.child!==expectedChild||!expectedChild?.__ownedStdio)throw Error('maintenance_owned_service_required');
    this.maintenanceHeld=true;this.maintenanceDrained=false;
    this.publish({state:'maintenance'});
    await this.stop(true,expectedChild);
    this.maintenanceDrained=true;
    return this.snapshot();
  }

  async resumeAfterMaintenance() {
    if(!this.maintenanceHeld||!this.maintenanceDrained||this.child||this.stopping)throw Error('maintenance_resume_unavailable');
    this.requireFreshOwnedStart=true;this.closing=false;
    const result=await this.connect();
    if(result.state==='ready'&&this.child){this.requireFreshOwnedStart=false;this.maintenanceHeld=false;this.maintenanceDrained=false;this.maintenanceAdmissionHold=false;}
    else this.closing=true;
    return result;
  }
}

module.exports = { DesktopRuntime, availablePort };
