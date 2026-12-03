const controls=/[\u0000-\u001f\u007f]/;

export function displayName(value: unknown) {
  if(typeof value!=='string')throw Object.assign(new Error('Enter a display name.'),{status:400});
  const normalized=value.normalize('NFKC').trim().replace(/\s+/g,' ');
  if(!normalized||normalized.length>80||controls.test(normalized))throw Object.assign(new Error('Use a display name of 1–80 characters.'),{status:400});
  return normalized;
}

export function username(value: unknown) {
  if(typeof value!=='string')throw Object.assign(new Error('Enter a username.'),{status:400});
  const normalized=value.normalize('NFKC').trim().toLowerCase();
  if(!/^[a-z0-9](?:[a-z0-9._-]{1,28}[a-z0-9])$/.test(normalized))throw Object.assign(new Error('Use 3–30 lowercase letters, numbers, dots, dashes or underscores.'),{status:400});
  return normalized;
}

export function suggestedUsername(email: string, id: string) {
  let base=email.split('@')[0].normalize('NFKC').toLowerCase().replace(/[^a-z0-9._-]+/g,'_').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g,'').slice(0,21);
  if(base.length<3)base='member';
  return `${base}_${id.replaceAll('-','').slice(0,8)}`;
}
