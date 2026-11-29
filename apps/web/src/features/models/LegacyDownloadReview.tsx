import { useI18n } from '../../i18n';
import { modelAcquisition } from '../../i18n/model-acquisition';
import { modelLibrary } from '../../i18n/model-library';
import { formatBytes } from './model-format';
import { Icon } from '../../components/Icon';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../api/client';
import { downloadReviewText, modelStorage } from '../../i18n/model-storage';

export function LegacyDownloadReview({ id, repository, file, bytes, license, bundles = false, estimate = false, onDownload, action }: { id: string; repository: string; file: string; bytes?: number; license?: string; bundles?: boolean; estimate?: boolean; onDownload: () => void; action: (blocked: boolean) => ReactNode }) {
  const { locale, messages: text } = useI18n(), copy = modelAcquisition[locale], library = modelLibrary(locale);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.modelDownloadEstimate>>>();
  const [error, setError] = useState('');
  const [requested, setRequested] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    setResult(undefined); setError('');
    if (!estimate) return;
    const request = new AbortController();
    void api.modelDownloadEstimate(id,repository,file,request.signal).then(value => {
      if (!request.signal.aborted) setResult(value);
    }).catch(reason => { if (!request.signal.aborted) setError(reason instanceof Error ? reason.message : text.common.error); });
    return () => request.abort();
  }, [id,repository,file,estimate,attempt,text.common.error]);
  const [available,unlisted] = modelStorage[locale];
  const [checking,shortfall,projector,fileLabel,noSpaceCheck] = downloadReviewText[locale];
  const missing = result ? Math.max(0,result.required_free_bytes-result.available_bytes) : 0;
  const blocked = !!error || missing > 0;
  useEffect(() => {
    if (!requested || (estimate && !result && !error)) return;
    setRequested(false);
    const dialog = form.current?.closest('dialog');
    if (!blocked && (!dialog || dialog.open)) onDownload();
  }, [requested, estimate, result, error, blocked, onDownload]);
  const knownSize = typeof bytes === 'number' && bytes > 0;
  const modelCard = <a className="review-source-link" href={`https://huggingface.co/${encodeURI(repository)}`} target="_blank" rel="noreferrer">{text.modelSearch.modelCard}<Icon name="external" size={14}/></a>;
  return <div className="legacy-download-review">
    <dl className="package-facts review-facts">
      <dt>{copy.transfer}</dt><dd>{result ? formatBytes(result.total_bytes, locale) : knownSize ? formatBytes(bytes, locale) : unlisted}</dd>
      {result && <><dt>{copy.space}</dt><dd>{formatBytes(result.required_free_bytes,locale)}</dd><dt>{available}</dt><dd>{formatBytes(result.available_bytes,locale)}</dd></>}
      {license && <><dt>{copy.license}</dt><dd>{license}</dd></>}
    </dl>
    {estimate && !result && !error && <p role="status" className="review-check">{checking}</p>}
    {error && <p role="alert" className="review-check">{error} <button type="button" className="text-button" onClick={()=>retry(value=>value+1)}>{text.common.retry}</button></p>}
    {missing > 0 && <p className="review-shortfall" role="status">{shortfall.replace('{size}',formatBytes(missing,locale))}</p>}
    {result?.includes_projector && <p>{projector}</p>}
    {!estimate && <p>{bundles ? noSpaceCheck : library.legacyPreflight}</p>}
    <details className="review-source"><summary>{library.details}</summary>
      <p><bdi>{repository}</bdi></p>
      <dl className="package-facts"><dt>{fileLabel}</dt><dd><bdi>{file}</bdi></dd>
        {result?.revision && <><dt>{copy.source}</dt><dd><code>{result.revision}</code></dd></>}
      </dl>
    </details>
    <form className="review-actions" ref={form} onSubmit={event => {
      event.preventDefault();
      if (blocked || requested) return;
      if (estimate && !result) setRequested(true);
      else onDownload();
    }}>{modelCard}{action(blocked || requested)}</form>
  </div>;
}
