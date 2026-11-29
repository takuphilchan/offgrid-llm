import type { DownloadProgress } from '../api/client';
import { useI18n } from '../i18n';
import {formatBytes} from '../features/models/model-format';

export function isActiveDownload(download?: DownloadProgress) {
  return download?.status === 'downloading' || download?.status === 'finalizing';
}

export function ModelDownloadProgress({ download }: { download: DownloadProgress }) {
  const { messages: text, language, locale } = useI18n();
  const percent = Number.isFinite(download.percent) ? Math.max(0, Math.min(100, download.percent)) : 0;
  const status = text.modelDownload[download.status] ?? text.common.loading;
  const speed = download.status === 'downloading' ? Math.max(0, download.speed) / (1024 * 1024) : 0;
  const retained = (download.status === 'failed' || download.status === 'cancelled') && download.bytes_done > 0;
  // Installation is a terminal state, not an indefinitely active transfer.
  if (download.status === 'complete') return <span className="installed-status" role="status">{text.models.installed}</span>;
  return <div className={`download-state ${download.status}`}>
    {isActiveDownload(download) && <div role="progressbar" aria-label={status} aria-valuenow={download.status === 'finalizing' || !download.bytes_total ? undefined : percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${percent}%` }} /></div>}
    <small role="status" title={retained?text.modelDownload.retained:undefined}>{status}{download.bytes_total>0 && <> · {new Intl.NumberFormat(language,{style:'percent',maximumFractionDigits:1}).format(percent/100)}</>}{download.bytes_done>0 && <> · {formatBytes(download.bytes_done,locale)}{download.bytes_total>0 && <> / {formatBytes(download.bytes_total,locale)}</>}</>}{speed > 0 && ` · ${speed.toFixed(1)} MB/s`}</small>
    {download.error && !(download.status==='cancelled' && /^download cancel(?:l)?ed(?:; partial data was kept for resume)?[.!]?$/i.test(download.error.trim())) && <p>{download.error}</p>}
  </div>;
}
