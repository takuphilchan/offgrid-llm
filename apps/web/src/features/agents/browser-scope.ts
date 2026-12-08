// Presentation validation only. The desktop and companion independently
// validate/pin every destination before granting or opening network access.
export function additionalBrowserOrigins(text:string, initialURL?:string, selectedSite?:string):string[] {
  if(text.length>32768)throw Error('computer_browser_scope_invalid');
  const entries=text.split(/\r?\n/).map(value=>value.trim()).filter(Boolean);
  const maximum = initialURL ? 15 : 16;
  if(entries.length>maximum)throw Error('computer_browser_scope_invalid');
  if(!entries.length&&!selectedSite)return [];
  try {
    const seen=new Set(initialURL ? [new URL(initialURL).origin] : []);
    // A manually entered equivalent (including a trailing slash) already
    // expresses the same choice. Validate the combined scope just once.
    if(selectedSite&&!entries.some(site=>new URL(site).origin===selectedSite))entries.push(selectedSite);
    if(entries.length>maximum)throw Error();
    return entries.map(value=>{
      const url=new URL(value),host=url.hostname;
      if(value.length>2048||new TextEncoder().encode(url.origin).byteLength>512||/[\u0000-\u0020\u007f]/.test(value)||url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host)||
        /^\d+(?:\.\d+){3}$/.test(host)||/\.(localhost|local|internal|test|invalid)$/.test(host)||seen.has(url.origin))throw Error();
      seen.add(url.origin);
      return url.origin;
    });
  } catch {throw Error('computer_browser_scope_invalid');}
}

export function forecastChartDataSite(value:string):string|undefined {
  try {
    const url=new URL(value);
    if(url.origin==='https://open-meteo.com'&&!url.username&&!url.password&&url.pathname==='/en/docs'&&url.hash==='#api_response')return 'https://api.open-meteo.com';
  }catch{/* Partial addresses are expected while the field is being edited. */}
}
