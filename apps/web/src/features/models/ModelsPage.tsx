import {CatalogHeader,InventoryHeader} from './ModelLibraryHeaders';
import { useWorkspace, useWorkspaceState } from '../../lib/workspace-context';
import { chatAvailable, supportsChat } from '../../api/model-capabilities';
import { interaction } from '../../i18n/interaction';
import { useWorkspaceRefresh } from '../../lib/workspace-refresh';
import { useEffect, useRef, useState } from 'react';
import { api, type CatalogModel, type DownloadProgress, type Model, type ModelCategory, type Verification } from '../../api/client';
import { Icon } from '../../components/Icon';
import { isActiveDownload, ModelDownloadProgress } from '../../components/ModelDownloadProgress';
import { useI18n } from '../../i18n';
import { ModelSearch } from './ModelSearch';
import { PackageModels } from './PackageModels';
import { modelAcquisition } from '../../i18n/model-acquisition';
import { ModelIdentity } from './ModelIdentity';
import { catalogDisplay, legacyDisplay, readableModelName } from './model-display';
import {ModelMark} from '../../components/ModelMark';
import { modelLibrary } from '../../i18n/model-library';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { workflow } from '../../i18n/workflow';
import { LibraryNavigation, type LibraryView } from './LibraryNavigation';
import { EmptyState } from '../../components/WorkspacePresentation';
import { workspaceRefinement } from '../../i18n/workspace-refinement';
import { LegacyDownloadReview } from './LegacyDownloadReview';
import { DownloadReviewDialog } from './DownloadReviewDialog';
import { LanguagePackageModels } from './LanguagePackageModels';
import { CatalogComparison } from './CatalogComparison';
import { modelComparison } from '../../i18n/model-comparison';
import { UtilityPopover } from '../../components/UtilityPopover';
import { workspaceOrder } from '../../i18n/workspace-order';
import { modelBundles } from '../../i18n/model-bundles';
import { workspaceAudit } from '../../i18n/workspace-audit';
import { OfflineModelImport } from './OfflineModelImport';
import { catalogDescription } from '../../i18n/catalog-descriptions';
import { InferenceEndpointModels } from './InferenceEndpointModels';
import { inferenceEndpoints } from '../../i18n/inference-endpoints';
import { EndpointOwnerPanel } from './EndpointOwnerPanel';
import { useModelOperations } from './use-model-operations';
import { PackageTransfers } from './PackageTransfers';

function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

function installedCatalogModel(model: CatalogModel, installed: Model[]): boolean {
  const stem = fileName(model.file).replace(/\.gguf$/i, '').toLowerCase();
  return installed.some(item => item.id.toLowerCase() === stem || item.id.toLowerCase() === model.id.toLowerCase());
}

function downloadFor(model: CatalogModel, progress: Record<string, DownloadProgress>): DownloadProgress | undefined {
  return progress[`${model.id}.gguf`];
}

export function ModelsPage({ models, selected, setSelected, onRefresh, onImportRefresh, onboardingPending }: { models: Model[]; selected: string; setSelected: (model: string) => void; onRefresh: () => Promise<void>; onImportRefresh: () => Promise<void>; onboardingPending: boolean }) {
  const { messages: text, locale , language} = useI18n();
  const { admin } = useWorkspace();
  const packageOperations = useModelOperations();
  const [bundles, setBundles] = useState(false);
  const [storageEstimate,setStorageEstimate] = useState(false);
  const [offlineImport, setOfflineImport] = useState(false);
  const [endpointOwner, setEndpointOwner] = useState(false);
  const [endpointRevision, setEndpointRevision] = useState(0);
  const [manageEndpoints, setManageEndpoints] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void api.systemIdentity(controller.signal).then(value => { if (!controller.signal.aborted) { setStorageEstimate(value.capabilities?.includes('gguf-storage-estimate-v1')===true); setBundles(value.capabilities?.includes('gguf-bundles-v1') === true); setOfflineImport(value.capabilities?.includes('gguf-offline-import-v1') === true); setEndpointOwner(value.capabilities?.includes('inference-endpoint-owner-v1') === true); } }).catch(() => {});
    return () => controller.abort();
  }, []);
  const [category, setCategory] = useWorkspaceState<ModelCategory>('models.category', 'language');
  const [view, setView] = useWorkspaceState<LibraryView>('models.view', 'installed');
  const [importDestination, setImportDestination] = useState(window.location.hash === '#/models/import');
  const discover = () => { setView('discover'); setDiscoverySource('curated'); document.getElementById('model-view-discover')?.focus(); };
  const [filters, setFilters] = useWorkspaceState<Partial<Record<ModelCategory, string>>>('models.installed-filters', {});
  const filter = filters[category] ?? '';
  const [catalogFilters, setCatalogFilters] = useWorkspaceState<Partial<Record<ModelCategory, string>>>('models.catalog-filters', {});
  const [comparisons, setComparisons] = useWorkspaceState<Partial<Record<ModelCategory, string[]>>>('models.catalog-comparisons', {});
  const [discoverySource,setDiscoverySource] = useWorkspaceState<'curated'|'search'>('models.discovery-source','curated');
  useEffect(() => {
    const applyDestination = () => { setImportDestination(window.location.hash === '#/models/import'); if (window.location.hash === '#/models/import') {
      setCategory('language');
      setView('installed');
    } else if (window.location.hash.startsWith('#/models/discover')) {
      setCategory('language');
      setView('discover');
      setDiscoverySource('curated');
      if (window.location.hash === '#/models/discover/vision') {
        setCatalogFilters(old => ({...old, language:'qwen3.5-2b'}));
      }
    } };
    applyDestination();
    window.addEventListener('hashchange', applyDestination);
    return () => window.removeEventListener('hashchange', applyDestination);
  }, []);
  const packageMode = category === 'speech_recognition' || category === 'speech_generation';
  const categories: ModelCategory[] = ['language', 'embeddings', 'speech_recognition', 'speech_generation'];
  const categoryCopy = modelAcquisition[locale];
  const categoryModels = models.filter(model => category === 'embeddings' ? model.type === 'embedding' : supportsChat(model));
  const localModels = categoryModels.filter(model=>model.engine !== 'onnx');
  const matchingModels = localModels.filter(model => model.id.toLocaleLowerCase(language).includes(filter.trim().toLocaleLowerCase(language)));
  // ONNX selectors are compatibility projections of package-owned models.
  // Their mutations belong to the typed package panel, never legacy file APIs.
  const visibleModels = matchingModels.filter(model => model.engine !== 'onnx' && !model.id.startsWith('endpoint:'));
  const [catalog, setCatalog] = useState<CatalogModel[]>([]);
  const progressRevision = useRef(0);
  const [discarding, setDiscarding] = useState<DownloadProgress | null>(null);
  const [progress, setProgress] = useState<Record<string, DownloadProgress>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [progressError, setProgressError] = useState('');
  const [operation, setOperation] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const [verifications, setVerifications] = useWorkspaceState<Record<string, Verification>>('models.verifications', {});
  const completed = useRef(new Set<string>());
  const activeOperations = useRef(new Set<string>());
  const needsChatModel = onboardingPending && !models.some(chatAvailable);
  const readyForFirstChat = onboardingPending && models.some(item => item.id === selected && chatAvailable(item));
  const sortedCatalog = catalog.filter(item => category === 'embeddings' ? item.type === 'embedding' : supportsChat(item)).sort((a, b) => {
    const rank = (item: CatalogModel) => (supportsChat(item) ? 2 : 0) + (item.recommended ? 1 : 0);
    return rank(b) - rank(a);
  });
  const compared = sortedCatalog.filter(item => comparisons[category]?.includes(item.id)).slice(0, 3);
  const catalogQuery = (catalogFilters[category] ?? '').trim().toLocaleLowerCase(language);
  const filteredCatalog = sortedCatalog.filter(item => [item.name, item.id, catalogDescription(language,item.id,item.description), item.parameters, item.quant].some(value => value?.toLocaleLowerCase(language).includes(catalogQuery)));

  const needsCatalog = view === 'discover' && discoverySource === 'curated' && !packageMode;
  const catalogRequest = useRef<AbortController | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const loadCatalog = async () => {
    if (!needsCatalog) return;
    catalogRequest.current?.abort();
    const controller = new AbortController();
    catalogRequest.current = controller;
    setLoading(true);
    setCatalogError('');
    try {
      const next = await api.catalog(controller.signal);
      if (!controller.signal.aborted) setCatalog(next);
    } catch (reason) {
      if (!controller.signal.aborted) setCatalogError(reason instanceof Error ? reason.message : text.common.error);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  useEffect(() => {
    if (needsCatalog) void loadCatalog();
    return () => catalogRequest.current?.abort();
  }, [needsCatalog]);
  const refreshProgress = async (signal?: AbortSignal) => {
    if (!admin) return;
    const revision = progressRevision.current;
    try {
      const next = await api.downloadProgress(signal);
      if (!signal?.aborted && revision === progressRevision.current) { setProgress(next); setProgressError(''); }
    } catch (reason) {
      if (!signal?.aborted && revision === progressRevision.current) setProgressError(reason instanceof Error ? reason.message : text.common.error);
    }
  };
  useEffect(() => {
    const controller = new AbortController();
    void refreshProgress(controller.signal);
    return () => { controller.abort(); progressRevision.current++; };
  }, [admin]);
  const load = async () => { setError(''); await Promise.all([loadCatalog(), refreshProgress()]); };
  useWorkspaceRefresh(load);
  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController(); let polling = false;
    const timer = window.setInterval(async () => {
      if (polling || controller.signal.aborted || document.visibilityState !== 'visible') return;
      polling = true;
      try {
        const revision = progressRevision.current;
        const next = await api.downloadProgress(controller.signal);
        if (controller.signal.aborted || revision !== progressRevision.current) return;
        setProgress(next);
        setProgressError('');
        const newlyComplete = Object.values(next).filter(item => item.status === 'complete' && !completed.current.has(item.file_name));
        if (newlyComplete.length > 0) {
          newlyComplete.forEach(item => completed.current.add(item.file_name));
          await onRefresh();
        }
      } catch (reason) { if (!controller.signal.aborted) setProgressError(reason instanceof Error ? reason.message : text.common.error); }
      finally { polling = false; }
    }, 1500);
    return () => { controller.abort(); clearInterval(timer); };
  }, [onRefresh, admin]);

  const download = async (model: Pick<CatalogModel, 'id' | 'repo' | 'file' | 'quant'>, enableKnowledge = false) => {
    const operationID = `download:${model.id}`;
    if (activeOperations.current.has(operationID)) return;
    activeOperations.current.add(operationID);
    setOperation(operationID);
    setError('');
    try {
      completed.current.delete(`${model.id}.gguf`);
      const accepted = await api.downloadModel(model, enableKnowledge);
      if (accepted.exists) await onRefresh();
      setProgress(await api.downloadProgress());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : text.common.error);
    } finally {
      activeOperations.current.delete(operationID);
      setOperation('');
    }
  };

  const cancel = async (download: DownloadProgress) => {
    setOperation(`cancel:${download.file_name}`);
    setError('');
    try {
      await api.cancelDownload(download.file_name);
      setProgress(await api.downloadProgress());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : text.common.error);
    } finally { setOperation(''); }
  };

  const discard = async () => {
    if (!discarding) return;
    progressRevision.current++;
    setOperation('discard:' + discarding.file_name);
    try {
      await api.discardDownload(discarding.file_name);
      progressRevision.current++;
      setProgress(old => { const next = { ...old }; delete next[discarding.file_name]; return next; });
    } finally { setOperation(''); }
  };

  const remove = async (model: Model) => {
    setOperation(`delete:${model.id}`);
    setError('');
    try {
      await api.deleteModel(model.id);
      setVerifications(old => { const next = { ...old }; delete next[model.id]; return next; });
      setConfirmDelete('');
      if (selected === model.id) setSelected('');
      await onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : text.common.error);
      throw reason;
    } finally { setOperation(''); }
  };

  const verify = async (model: Model) => {
    setOperation(`verify:${model.id}`);
    setError('');
    try { const result = await api.verifyModel(model.id); setVerifications(old => ({ ...old, [model.id]: result })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : text.common.error); }
    finally { setOperation(''); }
  };

  const transfers = Object.values(progress).filter(item => item.status !== 'complete' && !(!packageMode && view === 'discover' && discoverySource === 'curated' && filteredCatalog.some(model => `${model.id}.gguf` === item.file_name)));
  return <div className="stack models-workspace">
    {discarding && <ConfirmDialog title={categoryCopy.discard} body={`${discarding.file_name}\n\n${categoryCopy.discardConfirm}`} confirmLabel={categoryCopy.discard} confirm={discard} close={() => setDiscarding(null)} />}
    <div className="model-library-toolbar"><LibraryNavigation view={view} source={discoverySource} change={(next,source)=>{setView(next);if(next==='discover')setDiscoverySource(source);}} />
    <label className="model-category-control" title={categoryCopy.category}><Icon name={category==='speech_recognition'?'mic':category==='speech_generation'?'speaker':category==='embeddings'?'models':'chat'} size={17}/><span className="sr-only">{categoryCopy.category}</span><select className="model-category-filter" value={category} onChange={event=>setCategory(event.target.value as ModelCategory)}>{categories.map(value=><option key={value} value={value}>{categoryCopy[value]}</option>)}</select><Icon name="chevron-down" size={14}/></label></div>
    {!(view==='discover' && discoverySource==='search') && <p className="model-search-hint">{view === 'discover' ? text.guidance.discovery : category === 'language' ? text.guidance.languageModels : category === 'embeddings' ? text.guidance.embeddingModels : text.guidance.speechModels}</p>}
    <div id="model-library-panel" className="stack">
    {error && <div className="inline-error" role="alert">{error}<button onClick={() => void load()}>{text.common.refresh}</button></div>}
    {progressError && <div className="inline-error" role="alert">{progressError}<button onClick={() => void refreshProgress()}>{text.common.retry}</button></div>}
    {packageMode ? <PackageModels key={category} category={category} view={view} discoverySource={discoverySource} onDiscover={discover} operations={packageOperations.operations} refreshOperations={packageOperations.refresh} /> : <>
    {confirmDelete && <ConfirmDialog title={confirmDelete} body={workflow[locale].deleteModel} close={() => setConfirmDelete('')} confirm={async () => { const item = models.find(model => model.id === confirmDelete); if (item) await remove(item); }} />}
    {needsChatModel && !importDestination && <div className="setup-guidance" role="status"><strong>{text.onboarding.chooseModel}</strong><p>{text.onboarding.modelHint}</p></div>}
    {readyForFirstChat && <div className="setup-guidance"><p>{text.onboarding.firstReplyHint}</p><a className="primary-button" href="#/chat">{text.onboarding.startChat}</a></div>}
    {view === 'discover' && discoverySource === 'search' && (admin ? <ModelSearch key={category} estimate={storageEstimate} bundles={bundles} category={category} models={models} progress={progress} busy={operation !== ''} download={download} cancel={cancel} /> : <p className="permission-notice">{interaction[locale].adminOnly}</p>)}
    {view === 'installed' && (category==='language' || category==='embeddings') && <LanguagePackageModels key={category} category={category} filter={filter} onChanged={onRefresh}>{(packageCount,packageMatches,folder,packagesLoading)=><>
      <InventoryHeader count={localModels.length+packageCount} filter={filter} setFilter={value=>setFilters(old=>({...old,[category]:value}))} searchId="installed-model-search">
        {category==='embeddings' ? folder : admin && offlineImport && <OfflineModelImport onRefresh={onImportRefresh}/>}
      </InventoryHeader>
      {matchingModels.length === 0 ? !packageMatches && !packagesLoading && <EmptyState title={localModels.length+packageCount ? modelLibrary(locale).noMatches : text.models.empty} action={<button type="button" className="secondary-button" onClick={() => { if (localModels.length+packageCount) { setFilters(old => ({ ...old, [category]: '' })); document.getElementById('installed-model-search')?.focus(); } else discover(); }}>{localModels.length+packageCount ? workspaceRefinement[locale].clear : text.models.discover}</button>} /> : <div className="installed-models">{visibleModels.map(model => <article className={selected === model.id ? 'installed-model selected' : 'installed-model'} key={model.id}>
        <ModelIdentity model={{ ...legacyDisplay(model, catalog.find(item => installedCatalogModel(item, [model]))), name: readableModelName(model.id) }} />
        {verifications[model.id] && <div className="verification model-verification" role="status"><strong>{verifications[model.id].file_name}</strong><span>{verifications[model.id].message}</span><span>{verifications[model.id].sha256}</span></div>}
        <div className="model-actions">
          {supportsChat(model) && <button className="text-button" disabled={!chatAvailable(model)} aria-pressed={selected === model.id} onClick={() => setSelected(model.id)}>{selected === model.id && <Icon name="check" size={16} />}{selected === model.id ? workspaceAudit(locale).selected : workspaceOrder(locale).selectModel}</button>}
          <UtilityPopover compact align="end" label={`${workspaceOrder(locale).modelActions}: ${model.id}`} trigger={<Icon name="more" size={18} />} triggerClassName="utility-button icon-button" className="model-maintenance">
            {bundles && progress[`${model.id}.gguf`]?.repository && progress[`${model.id}.gguf`]?.source_file && <button className="text-button" disabled={!admin || operation !== '' || isActiveDownload(progress[`${model.id}.gguf`])} onClick={event => {
              event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
              const source = progress[`${model.id}.gguf`];
              void download({ id: model.id, repo: source.repository!, file: source.source_file!, quant: source.quantization ?? '' });
            }}>{modelBundles(locale).repair}</button>}
            <button className="text-button" disabled={!admin || operation !== ''} onClick={event => { event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover(); void verify(model); }}><Icon name="check" size={16} />{operation === `verify:${model.id}` ? text.common.loading : text.models.verify}</button><button className="danger-button" disabled={!admin || operation !== ''} onClick={event => { event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover(); setConfirmDelete(model.id); }}><Icon name="trash" size={16} />{text.models.delete}</button>
          </UtilityPopover>
        </div>
      </article>)}</div>}
    </>}</LanguagePackageModels>}
    {view === 'installed' && category === 'language' && <>
      {(!admin || !manageEndpoints) && <InferenceEndpointModels models={models} filter={filter} selected={selected} setSelected={setSelected} onChanged={onRefresh} management={false}/>}
      {admin && <details className="model-endpoint-settings" open={manageEndpoints} onToggle={event => setManageEndpoints(event.currentTarget.open)}>
        <summary>{inferenceEndpoints[locale].title}</summary>
        {manageEndpoints && <>
          <InferenceEndpointModels models={models} filter={filter} selected={selected} setSelected={setSelected} onChanged={onRefresh} refreshToken={endpointRevision} management/>
          {endpointOwner && <EndpointOwnerPanel onChanged={async () => { try { await onRefresh(); } finally { setEndpointRevision(value => value + 1); } }}/>}
        </>}
      </details>}
    </>}
    {view === 'discover' && discoverySource === 'curated' && <section className="model-section">
      <CatalogHeader hasItems={!!sortedCatalog.length} filter={catalogFilters[category]??''} setFilter={value=>setCatalogFilters(old=>({...old,[category]:value}))}/>
      {!!sortedCatalog.length && <>
        <CatalogComparison models={compared} clear={() => setComparisons(old => ({ ...old, [category]: [] }))} />
        {!filteredCatalog.length && <p role="status">{modelLibrary(locale).noMatches}</p>}
      </>}
      {catalogError && <div className="inline-error" role="alert">{catalogError}<button onClick={() => void loadCatalog()}>{text.common.retry}</button></div>}
      {!loading && !catalogError && sortedCatalog.length === 0 && <p role="status">{modelLibrary(locale).emptyCatalog}</p>}
      {loading && catalog.length === 0 ? <div className="catalog-grid"><div className="catalog-card skeleton-card" /><div className="catalog-card skeleton-card" /></div> : <div className="catalog-grid">{filteredCatalog.map(model => {
        const current = downloadFor(model, progress);
        const installed = installedCatalogModel(model, models);
        return <article className="catalog-card" key={model.id}>
          <ModelIdentity model={catalogDisplay(model)} badge={model.recommended ? <span className="status-pill model-recommended">{text.models.recommended}</span> : undefined} /><p>{catalogDescription(language,model.id,model.description)}</p>
          <label className="catalog-compare-choice"><input type="checkbox" checked={compared.some(item => item.id === model.id)} disabled={compared.length >= 3 && !compared.some(item => item.id === model.id)} onChange={event => setComparisons(old => ({ ...old, [category]: event.target.checked ? [...compared.map(item => item.id), model.id] : compared.filter(item => item.id !== model.id).map(item => item.id) }))} />{modelComparison[locale].choose}<span className="sr-only"> {model.name}</span></label>
          <div className="model-meta"><span>{model.parameters}</span>{model.min_ram_gb > 0 && <span>{model.min_ram_gb} GB RAM</span>}</div>
          {current && current.status !== 'complete' && <ModelDownloadProgress download={current} />}
          <div className="catalog-actions">
            {installed ? <span className="installed-status" role="status"><Icon name="check" size={15} />{text.models.installed}</span>
              : current && isActiveDownload(current) ? <button className="danger-button" disabled={!admin || operation !== ''} onClick={() => void cancel(current)}>{text.models.cancel}</button>
              : current && ['cancelled', 'failed'].includes(current.status) ? <button className="primary-button" disabled={!admin || operation !== ''} onClick={() => void download(model)}>{text.models.resume}</button>
              : <DownloadReviewDialog name={model.name} disabled={!admin || !model.repo || operation !== ''}>{close =>
                <LegacyDownloadReview id={model.id} estimate={storageEstimate} bundles={bundles} repository={model.repo} file={model.file} bytes={model.size_bytes} license={model.license}
                  onDownload={() => { close(); void download(model); }}
                  action={blocked => <button type="submit" className="primary-button" disabled={blocked || !admin || operation !== ''}>{text.models.download}</button>}/>
              }</DownloadReviewDialog>}
            {current && ['cancelled', 'failed', 'interrupted'].includes(current.status) && <button className="text-button" disabled={!admin || operation !== ''} onClick={() => setDiscarding(current)}><Icon name="trash" size={16} />{categoryCopy.discard}</button>}
          </div>
        </article>;
      })}</div>}
    </section>}
    </>}
    <PackageTransfers {...packageOperations} legacyCount={transfers.length} legacyActive={transfers.some(item => isActiveDownload(item) || item.status === 'failed')}>
    {transfers.map(item => {
      const catalogItem = catalog.find(model => `${model.id}.gguf` === item.file_name);
      const source = item.repository && item.source_file && item.model_id ? { id: item.model_id, repo: item.repository, file: item.source_file, quant: item.quantization ?? '' } : catalogItem;
      return <article className="transfer-row" key={item.file_name}>
        <div className="transfer-model"><ModelMark id={item.model_id||item.file_name} repository={item.repository}/>
          <div><h3 title={item.file_name}>{catalogItem?.name || readableModelName(item.file_name)}</h3><ModelDownloadProgress download={item}/></div>
        </div>
        <div className="transfer-actions">
          {isActiveDownload(item) ? <button type="button" className="secondary-button" disabled={!admin || operation!==''} onClick={()=>void cancel(item)}>{text.models.cancel}</button>
            : <button type="button" className="secondary-button" disabled={!admin || operation!=='' || !source} onClick={()=>{if(source)void download(source,item.enable_knowledge===true);}}>{text.models.resume}</button>}
          {!isActiveDownload(item) && <button type="button" className="icon-button" title={categoryCopy.discard} aria-label={categoryCopy.discard} disabled={!admin || operation!==''} onClick={()=>setDiscarding(item)}><Icon name="trash" size={16}/></button>}
        </div>
      </article>;
    })}
    </PackageTransfers>
    </div>
  </div>;
}
