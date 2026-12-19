export const guestNameLimit=60;

/** Optional, self-reported attribution. Never used for access or upload ownership. */
export function guestDisplayName(value:unknown):string|null{
  if(value==null)return null;
  if(typeof value!=='string'||value.length>guestNameLimit||/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(value))
    throw Object.assign(Error('Use a single line of up to '+guestNameLimit+' characters for your name.'),{status:400});
  const name=value.trim().replace(/\s+/gu,' ');
  return /[^\p{Cf}\s]/u.test(name)?name:null;
}
