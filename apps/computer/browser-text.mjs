// Read visible text across open shadow roots without exposing protected editable
// values. Hard bounds reject oversized documents instead of claiming complete
// coverage over content we did not inspect. Values never enter metadata digests.
export function documentText(options){
  const pieces=[];let visited=0,length=0;
  const excerpts=new Map();
  let activeExcerpt=null;
  const append=text=>{
    pieces.push(text);
    if(activeExcerpt&&activeExcerpt.text.length<1202)activeExcerpt.text+=text.slice(0,1202-activeExcerpt.text.length);
  };
  const sensitive=/password|passcode|secret|credential|token|username|one[- ]time[- ]code|verification[- ]code|credit[- ]card|card[- ]number|cc-number|cc-csc|cvv|cvc/i;
  const walk=node=>{
    if(++visited>50000)throw Error('Document exceeds text observation bounds.');
    if(node.nodeType===Node.TEXT_NODE){
      const text=node.textContent;length+=text.length;
      if(length>2*1024*1024)throw Error('Document exceeds text observation bounds.');
      append(text);return;
    }
    if(node.nodeType!==Node.ELEMENT_NODE&&node.nodeType!==Node.DOCUMENT_FRAGMENT_NODE)return;
    if(node.nodeType===Node.ELEMENT_NODE){
      if(node.matches('script,style,noscript,template,input,textarea,select,[data-offgrid-private]'))return;
      const style=getComputedStyle(node);
      if(style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse'||style.opacity==='0'||style.contentVisibility==='hidden')return;
      if(node.isContentEditable){
        const root=node.getRootNode();
        const labelled=(node.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>root.getElementById?.(id)?.textContent||'').join(' ');
        if(sensitive.test([node.id,node.getAttribute('aria-label'),node.getAttribute('name'),node.getAttribute('autocomplete'),labelled].join(' ')))return;
      }
      if(node.tagName==='BR'){append('\n');return;}
      const previous=activeExcerpt;
      if(options?.reading){
        if(node.matches('nav,aside,footer,[role="navigation"],[role="complementary"],[role="contentinfo"]'))activeExcerpt=null;
        else if(!activeExcerpt){
          const landmark=node.matches('main,[role="main"]')?'main':node.matches('article,[role="article"]')?'article':null;
          if(landmark&&!excerpts.get(landmark)?.text.trim()){
            activeExcerpt={landmark,text:''};excerpts.set(landmark,activeExcerpt);
          }
        }
      }
      const block=!['inline','contents','inline-block'].includes(style.display);
      if(block)append('\n');
      if(node.shadowRoot)walk(node.shadowRoot);
      else if(node.tagName==='DETAILS'&&!node.open){
        const summary=node.querySelector(':scope > summary');if(summary)walk(summary);
      }else{
        const assigned=node.tagName==='SLOT'?node.assignedNodes():[];
        for(const child of assigned.length?assigned:node.childNodes)walk(child);
      }
      if(block)append('\n');
      activeExcerpt=previous;return;
    }
    for(const child of node.childNodes)walk(child);
  };
  if(document.body)walk(document.body);
  const text=pieces.join('').trim();
  if(typeof options?.verify==='string'){
    const index=text.indexOf(options.verify);
    const result={verified:index>=0,revision:window.__offgridRevision};
    if(index>=0){
      let start=Math.max(0,index-100), end=Math.min(text.length,index+options.verify.length+100);
      if(start>0&&/[\uDC00-\uDFFF]/u.test(text[start]))start--;
      if(end<text.length&&/[\uDC00-\uDFFF]/u.test(text[end]))end++;
      result.passage={text:text.slice(start,end),limited:start>0||end<text.length};
      result.title=document.title.slice(0,256);
    }
    return result;
  }
  if(!options?.reading)return text;
  const excerpt=excerpts.get('main')?.text.trim()?excerpts.get('main'):excerpts.get('article');
  if(!excerpt?.text.trim())return {text};
  const clipped=excerpt.text.slice(0,1200).replace(/[\uD800-\uDBFF]$/u,'').trim();
  return {text,reading_excerpt:{landmark:excerpt.landmark,text:clipped,limited:excerpt.text.length>1200}};
}
