// The picker copies public pages only. A URL never travels back to Drip Cat.
// A new GET intentionally leaves behind query parameters, forms and POST bodies
// by rejecting those pages, rather than duplicating browser navigation history.
function pickerURL(raw) {
  if(typeof raw!=='string')return '';
  const value=raw.trim();
  if(!value||value.length>600||/[?#@\\\s\p{C}]/u.test(value))return '';
  try {
    const url=new URL(/^https:\/\//i.test(value)?value:'https://'+value);
    const {hostname,protocol,port,pathname,username,password}=url;
    if(protocol!=='https:'||port||username||password||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(hostname))return '';
    if(/(?:^|\.)(?:ransommccauley\.com|localhost|example|internal|test|local|intranet|home|localdomain|invalid|arpa|onion|lan|nip\.io|sslip\.io|lvh\.me|googleusercontent\.com|docs\.google\.com|drive\.google\.com|mail\.google\.com|mail|bank|gov|health)$/i.test(hostname))return '';
    const path=decodeURIComponent(pathname);
    if(/[?%#@\\\p{C}]|\/\/|[a-z0-9_-]{36,}|\d{8}|\.(?:apk|dmg|pdf|zip|js|exe|svg|msi|docx?)$/iu.test(path))return '';
    if(/(?:^|[.\/_-])(?:accounts?|billing|banking|payments?|checkout|login|log[-_]?out|sign[-_]?(?:in|up|out)|orders?|private|cart|bag|inbox|password|auth|oauth|sso|profiles?|settings|messages?|otp|invite|session|register|token|logout|delete|remove|unsubscribe|action|reset|admin|wallet|download|callback|redirect|verify|secure)(?:$|[.\/_-])/i.test(hostname+path))return '';
    return url.href;
  } catch {return ''}
}
