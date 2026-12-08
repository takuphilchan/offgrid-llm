import {useRef, useState} from 'react';
import type {ComputerSession} from '../../api/client';
import {useI18n} from '../../i18n';
import {computerExperience} from '../../i18n/computer-experience';
import {composerAccess} from '../../i18n/composer-access';
import {additionalBrowserOrigins} from './browser-scope';

export function PrepareBrowserSites({workspace, policy, disabled, sites, onPrepared}: {
  workspace: string; policy: ComputerSession['approval_mode']; disabled: boolean; sites:string[]; onPrepared: (origins:string[]) => void;
}) {
  const {locale} = useI18n(), copy = computerExperience(locale);
  const [site,setSite] = useState(''), [extra,setExtra] = useState('');
  const [network,setNetwork] = useState<'direct'|'trusted-vpn'>('direct');
  const [pending,setPending] = useState(false), [error,setError] = useState('');
  const [open,setOpen] = useState(false);
  const locked = useRef(false);
  const prepare = window.electron?.prepareBrowserSessionAccess;
  if (policy === 'ask_every_time' || !prepare) return null;
  const review = async () => {
    if (locked.current || disabled) return;
    locked.current = true; setPending(true); setError('');
    try {
      const initial = additionalBrowserOrigins(site);
      if (initial.length !== 1) throw Error('computer_browser_scope_invalid');
      const origins = [...initial,...additionalBrowserOrigins(extra,initial[0])];
      const approved = await prepare({workspace,approvalMode:policy,networkMode:network,origins});
      if (!approved.enabled || approved.workspace !== workspace || !approved.origins) throw Error('computer_browser_scope_changed');
      onPrepared(approved.origins);
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : '';
      setError(code.endsWith('consent_declined') ? copy.declined : code.endsWith('computer_browser_scope_invalid') ? copy.invalidScope : copy.scopeChanged);
    } finally {
      locked.current = false; setPending(false);
    }
  };
  return <details className="access-folder-details" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{composerAccess[locale].sites}</summary>
    {sites.length>0&&<div className="access-sites">{sites.map(origin=><bdi key={origin}>{origin}</bdi>)}</div>}
    {open && <fieldset disabled={disabled || pending}>
      <label className="field">{copy.website}<input type="url" value={site} onChange={event=>setSite(event.target.value)}/></label>
      <label className="field">{copy.additionalSites}<textarea rows={2} value={extra} onChange={event=>setExtra(event.target.value)}/></label>
      <small>{copy.additionalSitesHint}</small>
      <label className="field">{copy.networkSettings}<select aria-label={copy.networkSettings} value={network} onChange={event=>setNetwork(event.target.value as typeof network)}>
        <option value="direct">{copy.directNetwork}</option><option value="trusted-vpn">{copy.trustedNetwork}</option>
      </select></label>
      {network === 'trusted-vpn' && <p>{copy.networkWarning}</p>}
      <button type="button" className="secondary-button" disabled={!site.trim()} onClick={()=>void review()}>{copy.allow}</button>
    </fieldset>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
