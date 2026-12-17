import {collectionFilters} from '../src/lib/collection-query';
import {orderedPage} from './list-order';
import type {OrganizationDB} from './organization';

type Actor={id:string;household_id?:string;kind?:string};

export const guestLinkSource=(hosted:boolean)=>`FROM ${hosted?'wedding_events':'album_upload_links'} l JOIN albums a ON a.id=l.album_id
  JOIN users u ON u.id=a.owner AND u.disabled=0 ${hosted?'AND u.household_id=a.household_id':''}
  WHERE a.owner=? AND a.hidden=0 AND a.archived=0 AND l.closes>?`;

export async function listSortedShares(db:OrganizationDB,url:URL,actor:Actor,owner:string,all:boolean,hosted:boolean){
  const includeGuests=url.searchParams.get('include')==='guest-uploads'&&actor.kind!=='device';
  const filters=collectionFilters(url);
  const where:string[]=[],params:(string|number)[]=[];
  let source=`SELECT s.id,s.entry_id,s.album_id,s.owner,s.expires,s.created,s.updated,s.allow_download,s.access_kind,s.page_key,
    s.password_hash IS NOT NULL protected,COALESCE(e.name,a.title) name,COALESCE(e.size,0) size,
    CASE WHEN a.id IS NULL THEN e.kind ELSE 'album' END kind,u.display_name owner_display_name,u.username owner_username
    ${hosted?',s.household_id':''}${includeGuests?",'share' link_type,0 shared_gallery,NULL collection_id":''}
    FROM shares s LEFT JOIN entries e ON e.id=s.entry_id LEFT JOIN albums a ON a.id=s.album_id
    LEFT JOIN users u ON u.id=s.owner ${hosted?'AND u.household_id=s.household_id':''}`;
  if(includeGuests){
    source+=` UNION ALL SELECT 'guest-upload:'||a.id,NULL,a.id,a.owner,l.closes,l.created,l.updated,l.gallery_downloads,NULL,a.page_key,
      0,a.title,0,'album',u.display_name,u.username${hosted?',a.household_id':''},'guest-upload',l.gallery_id IS NOT NULL,l.collection_id
      ${guestLinkSource(hosted)}`;
    params.push(actor.id,Date.now());
  }
  if(hosted){where.push('listing.household_id=?');params.push(actor.household_id!);}
  if(!all){where.push('listing.owner=?');params.push(owner);}
  if(filters.name){where.push('instr(lower(listing.name),lower(?))>0');params.push(filters.name);}
  const date=(url.searchParams.get('sort')||'updated')==='updated'?'COALESCE(listing.updated,listing.created)':'listing.created';
  if(filters.from!==null){where.push(date+'>=?');params.push(filters.from);}
  if(filters.to!==null){where.push(date+'<?');params.push(filters.to+86400000);}
  if(filters.favourite){where.push('EXISTS(SELECT 1 FROM entry_favourites f WHERE f.user_id=? AND (f.entry_id=listing.entry_id OR EXISTS(SELECT 1 FROM album_items ai WHERE ai.album_id=listing.album_id AND ai.entry_id=f.entry_id)))');params.push(actor.id);}
  if(filters.tag){where.push('EXISTS(SELECT 1 FROM entry_tags et JOIN tags t ON t.id=et.tag_id WHERE t.id=? AND t.owner=? AND t.album_id IS NULL AND (et.entry_id=listing.entry_id OR EXISTS(SELECT 1 FROM album_items ai WHERE ai.album_id=listing.album_id AND ai.entry_id=et.entry_id)))');params.push(filters.tag,actor.id);}
  const scope=JSON.stringify(['shares',hosted?actor.household_id:actor.id,owner,all,filters,...(includeGuests?['guest-uploads']:[])]);
  const query=orderedPage({links:true,table:'('+source+') AS listing',where:where.join(' AND ')||'1=1',params,url,scope});
  const result=query.finish(await db.all(query.sql,query.params));
  return {shares:result.items.map(row=>({...row,protected:!!row.protected})),nextCursor:result.nextCursor};
}
