import {HubHeader} from './ModelLibraryHeaders';
import { useWorkspaceState } from '../../lib/workspace-context';
import { useEffect, useRef, useState } from 'react';
import { api, type CatalogModel, type DiscoveredModel, type DiscoveredFile, type DownloadProgress, type Model, type ModelCategory } from '../../api/client';
import { useI18n } from '../../i18n';
import { isActiveDownload, ModelDownloadProgress } from '../../components/ModelDownloadProgress';
import { formatBytes } from './model-format';
import { LegacyDownloadReview } from './LegacyDownloadReview';
import { modelAcquisition } from '../../i18n/model-acquisition';
import { SearchField } from '../../components/SearchField';
import {ModelMark} from '../../components/ModelMark';
import { ModelChoice } from '../../components/ModelChoice';
import { modelBundles } from '../../i18n/model-bundles';

type Props = {
  category?: ModelCategory;
  models: Model[];
  progress: Record<string, DownloadProgress>;
  busy: boolean;
  bundles?: boolean;
  estimate?: boolean;
  download: (model: Pick<CatalogModel, 'id' | 'repo' | 'file' | 'quant'>) => Promise<void>;
  cancel: (progress: DownloadProgress) => Promise<void>;
};

export function ModelSearch({ category, models, progress, busy, download, cancel, bundles = false, estimate = false }: Props) {
  const { messages: text, locale } = useI18n();
  const copy = text.modelSearch;
  const [query, setQuery] = useWorkspaceState(`models.${category}.query`, '');
  const [results, setResults] = useWorkspaceState<DiscoveredModel[] | null>(`models.${category}.results`, null);
  const [repo, setRepo] = useWorkspaceState(`models.${category}.repo`, '');
  const [files, setFiles] = useWorkspaceState<DiscoveredFile[]>(`models.${category}.files`, []);
  const [selected, setSelected] = useWorkspaceState(`models.${category}.file`, '');
  const [loading, setLoading] = useState(false);
  const [filesLoading, setFilesLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const fileRequest = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); fileRequest.current?.abort(); }, []);

  const search = async () => {
    if (!query.trim()) return;
    request.current?.abort(); fileRequest.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setFilesLoading(false); setResults(null); setRepo(''); setFiles([]); setError('');
    try {
      const response = await api.searchModels(query.trim(), controller.signal, category);
      if (!controller.signal.aborted) setResults(response.results ?? []);
    } catch {
      if (!controller.signal.aborted) setError(copy.unavailable);
    } finally { if (!controller.signal.aborted) setLoading(false); }
  };
  const chooseRepo = async (id: string) => {
    fileRequest.current?.abort();
    if (repo === id) { setRepo(''); setFiles([]); setSelected(''); setFilesLoading(false); return; }
    const controller = new AbortController(); fileRequest.current = controller;
    setRepo(id); setFiles([]); setSelected(''); setFilesLoading(true); setError('');
    try {
      const response = await api.modelFiles(id, controller.signal);
      if (!controller.signal.aborted) {
        const choices = response.files ?? [];
        setFiles(choices);
        setSelected(choices.find(file => file.supported && file.quant === 'Q4_K_M')?.id ?? choices.find(file => file.supported)?.id ?? '');
      }
    } catch { if (!controller.signal.aborted) setError(copy.unavailable); }
    finally { if (!controller.signal.aborted) setFilesLoading(false); }
  };
  const choice = files.find(file => file.id === selected);
  const current = choice ? progress[`${choice.id}.gguf`] : undefined;
  const installed = choice && models.some(model => model.id === choice.id);

  return <section className="model-section model-search" aria-labelledby="model-search-title">
    <HubHeader hint={copy.hint}/>
    <form className="model-search-form" onSubmit={event => { event.preventDefault(); void search(); }}>
      <SearchField id="model-search-query" label={copy.query} value={query} maxLength={200} onChange={value => { request.current?.abort(); fileRequest.current?.abort(); setLoading(false); setFilesLoading(false); setQuery(value); }} />
      <button className="primary-button" disabled={loading || !query.trim()}>{loading ? text.common.loading : copy.search}</button>
    </form>
    {error && <div role="alert" className="inline-error">{error}</div>}
    {results?.length === 0 && <p role="status">{copy.empty}</p>}
    <div className="model-search-results" aria-busy={loading}>
      {results?.map(result => <article className="model-search-result" key={result.id}>
        <div className="model-search-repo"><div><h3><ModelMark repository={result.id}/><bdi>{result.id}</bdi></h3></div>
          <button className="secondary-button" aria-expanded={repo === result.id} onClick={() => void chooseRepo(result.id)}>{modelAcquisition[locale].preview}</button></div>
        {repo === result.id && filesLoading && <p role="status">{text.common.loading}</p>}
        {repo === result.id && !filesLoading && <div className="model-search-files">
          {!files.some(file => file.supported) ? <p role="status">{copy.noFiles}</p> : <>
            {files.filter(file => file.supported).length > 1 && <ModelChoice defaultOpen label={copy.file} placeholder={copy.noFiles} value={selected} disabled={busy} onChange={setSelected}
              options={files.map(file => ({ identity:{repository:result.id,name:file.file}, id: file.id, name: file.file, disabled: !file.supported, details: [file.size_bytes > 0 ? formatBytes(file.size_bytes, locale) : copy.unknownSize, file.quant, !file.supported ? copy.unsupported : ''].filter(Boolean).join(' · ') }))} />}
            {choice && <LegacyDownloadReview key={choice.id} id={choice.id} repository={repo} file={choice.file} bytes={choice.size_bytes} bundles={bundles} estimate={estimate}
              onDownload={() => void download({ id: choice.id, repo, file: choice.file, quant: choice.quant })}
              action={blocked => installed && !bundles ? <span className="installed-status" role="status">{text.models.installed}</span> : current && isActiveDownload(current)
                ? <button type="button" className="danger-button" disabled={busy} onClick={() => void cancel(current)}>{text.models.cancel}</button>
                : <button type="submit" className="primary-button" disabled={busy || blocked || !choice.supported}>{installed ? modelBundles(locale).repair : current && current.bytes_done > 0 && ['failed', 'cancelled'].includes(current.status) ? text.models.resume : text.models.download}</button>}/>}
            {current && current.status !== 'complete' && <ModelDownloadProgress download={current} />}
          </>}
        </div>}
      </article>)}
    </div>
  </section>;
}
