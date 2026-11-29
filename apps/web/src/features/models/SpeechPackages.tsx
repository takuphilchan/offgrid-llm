import { useEffect, useRef, useState } from 'react';
import { api, type ModelCategory } from '../../api/client';
import { FilePicker } from '../../components/FilePicker';
import { useI18n } from '../../i18n';
import { speechModels } from '../../i18n/speech-models';
import { useWorkspace } from '../../lib/workspace-context';
import { formatBytes } from './model-format';
import { packageMatchesCategory, preparePackageImport } from './package-import';

export function PackageFolderImport({ category, onChanged }: { category: ModelCategory; onChanged: () => Promise<void> }) {
  const { locale, messages } = useI18n();
  const { admin } = useWorkspace();
  const copy = speechModels[locale];
  const [prepared, setPrepared] = useState<Awaited<ReturnType<typeof preparePackageImport>> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selection = useRef(0), active = useRef<AbortController | null>(null);
  useEffect(() => () => { selection.current++; active.current?.abort(); }, []);
  if (!admin) return null;
  async function choose(files: File[]) {
    const revision = ++selection.current;
    setPrepared(null); setError('');
    try {
      const result = await preparePackageImport(files);
      if (revision !== selection.current) return;
      if (!packageMatchesCategory(result.manifest, category)) throw Error(copy.invalid);
      setPrepared(result);
    } catch { if (revision === selection.current) setError(copy.invalid); }
  }
  async function install() {
    if (!prepared || active.current) return;
    const controller = new AbortController();
    active.current = controller; setBusy(true); setError('');
    try {
      await api.importModelPackage(prepared.body, controller.signal);
      setPrepared(null);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : messages.common.error);
    } finally {
      try { await onChanged(); }
      catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : messages.common.error); }
      active.current = null; setBusy(false);
    }
  }
  return <section className="package-folder-import" aria-label={copy.import}>
    <FilePicker label={copy.folder} directory disabled={busy} onFiles={choose}/>
    {prepared && <div className="model-actions">
      <span>{prepared.manifest.name} · {prepared.manifest.revision} · {formatBytes(prepared.manifest.artifacts.reduce((n, artifact) => n + artifact.size, 0), locale)}</span>
      <button type="button" className="primary-button" disabled={busy} onClick={() => void install()}>{busy ? messages.common.loading : copy.import}</button>
      {busy && <button type="button" className="text-button" onClick={() => active.current?.abort()}>{messages.models.cancel}</button>}
    </div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
