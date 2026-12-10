import {join} from 'node:path';
import {isFilmAssetId} from '../media-container/album-film-contract';

export function albumFilmFile(directory:string,id:unknown){
  if(!isFilmAssetId(id))throw Error('Invalid album video asset identifier.');
  return join(directory,id);
}
