import type {ChatSession} from '../../api/client';
import {BrandMark} from '../../components/BrandMark';
import {Icon} from '../../components/Icon';
import {useI18n} from '../../i18n';
import {chatFiles} from '../../i18n/chat-files';
import {useWorkspace} from '../../lib/workspace-context';
import {workSurface} from '../../i18n/work-surface';
import {useContext} from 'react';
import {SidebarContext} from '../../components/shell/SidebarSlot';
import './work-home.css';
import {visibleSessionTitle} from './chat-presentation';
import {useWorkspaceBehavior} from '../../lib/workspace-behavior';

export function WorkHome({sessions:recent,open,addFile}:{sessions:ChatSession[];open:(session:ChatSession)=>void;addFile?:()=>void}) {
 const {locale,messages,language}=useI18n(),copy=workSurface(locale);
 const {knowledge}=useWorkspace();
 const [showRecent]=useWorkspaceBehavior('recent-on-home');
 const sessions = useContext(SidebarContext).historyVisible || !showRecent ? [] : recent;
 return <section className="work-home" aria-label={copy.home}>
  <div className="work-home-intro"><span className="work-home-brand" aria-hidden="true"><BrandMark /></span><h2>{copy.welcome}</h2></div>
  {(addFile || knowledge) && <div className="work-home-actions">
    {addFile && <button type="button" onClick={addFile}><Icon name="file" size={17}/>{chatFiles(locale).add}</button>}
    {knowledge && <a href="#/knowledge"><Icon name="knowledge" size={17}/>{copy.library}</a>}
  </div>}
  {sessions.length>0&&<div className="work-home-recent"><h3>{messages.chat.conversations}</h3><ul>{sessions.slice(0,3).map(session=><li key={session.name}><button onClick={()=>open(session)}><Icon name="chat" size={17}/><span><bdi className="work-home-session-name">{visibleSessionTitle(session)}</bdi></span>{Number.isFinite(Date.parse(session.updated_at))&&<time dateTime={session.updated_at}>{new Date(session.updated_at).toLocaleDateString(language,{month:'short',day:'numeric'})}</time>}</button></li>)}</ul></div>}
 </section>;
}
