import {Icon} from './Icon';

export function AgentProviderMark({id}: {id:string}) {
  const file = id === 'hermes' ? 'hermes-agent.png' : id === 'openclaw' ? 'openclaw.png' : '';
  return <span className="provider-glyph" aria-hidden="true">{file
    ? <img src={'./brands/'+file} alt="" width="32" height="32"/>
    : <Icon name="agents" size={22}/>}</span>;
}
