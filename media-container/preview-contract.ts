export const IMAGE_PIXEL_LIMIT=60_000_000;
export const PHOTO_VIEWER={filename:'viewer-1440-q82.webp',width:1440,height:1440,fit:'inside',quality:82} as const;
export const LEGACY_VIEWER={filename:'viewer-2048.webp',width:2048,height:2048,fit:'inside',quality:87} as const;
export function viewerRecipe(photo:boolean){return photo?PHOTO_VIEWER:LEGACY_VIEWER;}
