export type FilmStyle={soundtrack:'happy'|'none';transition:'dissolve'|'dip'|'cut'};
// Bump when the renderer's framing changes. Automatic highlights and every new
// chapter checkpoint record it, so older renders are replaced once.
// 2: portrait-majority films are 720x1280; photos sit over a blurred copy of themselves.
export const filmLayout=2;
export const defaultFilmStyle:FilmStyle={soundtrack:'happy',transition:'dissolve'};
export const legacyFilmStyle:FilmStyle={soundtrack:'none',transition:'cut'};

export function filmStyle(input:{soundtrack?:unknown;transition?:unknown},defaults=defaultFilmStyle):FilmStyle|null{
  const soundtrack=input.soundtrack===undefined?defaults.soundtrack:input.soundtrack;
  const transition=input.transition===undefined?defaults.transition:input.transition;
  if(soundtrack!=='happy'&&soundtrack!=='none'||transition!=='dissolve'&&transition!=='dip'&&transition!=='cut')return null;
  return {soundtrack,transition};
}

export const isFilmAssetId=(id:unknown):id is string=>typeof id==='string'&&id.length===36&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
