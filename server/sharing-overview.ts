// "Albums & folders" on the Shared page: everything the signed-in person shares, and every way it is shared,
// in one list. Counts only; the share sheet of each album, folder or file manages the details.
// Email guests and photographer links exist on hosted openBacky only.
import type {OrganizationDB} from './organization';

type Row=Record<string,any>;
export type SharingOverviewItem={type:'album'|'folder'|'file';id:string;name:string;hidden:boolean;parent:string|null;
  household:number;accounts:number;guests:number;links:number;albumLink:boolean;requests:number;addPhotosUntil:number|null;photographers:number};

const LIMIT=200;

export async function sharingOverview(db:OrganizationDB,actor:{id:string},hosted:boolean,now:number):Promise<{items:SharingOverviewItem[]}>{
  const uploadLinks=hosted?'wedding_events':'album_upload_links';
  const openUploads=`FROM ${uploadLinks} w WHERE w.album_id=a.id AND w.closes>?2`+(hosted?'':' AND a.hidden=0 AND a.archived=0');
  const albumShared=[
    `EXISTS(SELECT 1 ${openUploads})`,
    'EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id)','EXISTS(SELECT 1 FROM recipient_shares r WHERE r.album_id=a.id AND (r.expires_at IS NULL OR r.expires_at>?2))',
    'EXISTS(SELECT 1 FROM shares s WHERE s.album_id=a.id AND (s.expires=0 OR s.expires>?2))','EXISTS(SELECT 1 FROM album_member_links l WHERE l.album_id=a.id)',
    ...(hosted?['EXISTS(SELECT 1 FROM album_guest_invites i WHERE i.album_id=a.id AND (i.accepted_at IS NULL OR i.access_expires>?2))','EXISTS(SELECT 1 FROM studio_cards c WHERE c.album_id=a.id AND c.revoked=0 AND c.expires>?2)']:[]),
  ].join(' OR ');
  const albums=await db.all(`SELECT a.id,a.title name,a.hidden,
      (SELECT COUNT(*) FROM album_grants g JOIN users u ON u.id=g.user_id AND u.disabled=0 WHERE g.album_id=a.id) household,
      (SELECT COUNT(DISTINCT r.recipient) FROM recipient_shares r WHERE r.album_id=a.id AND (r.expires_at IS NULL OR r.expires_at>?2)) accounts,
      (SELECT COUNT(*) FROM shares s WHERE s.album_id=a.id AND (s.expires=0 OR s.expires>?2)) links,
      EXISTS(SELECT 1 FROM album_member_links l WHERE l.album_id=a.id) album_link,
      (SELECT COUNT(*) FROM album_access_requests q WHERE q.album_id=a.id AND q.status='pending') requests,
      (SELECT closes ${openUploads}) add_photos_until,
      ${hosted?`(SELECT COUNT(*) FROM album_guest_invites i WHERE i.album_id=a.id AND (i.accepted_at IS NULL OR i.access_expires>?2)) guests,
      (SELECT COUNT(*) FROM studio_cards c WHERE c.album_id=a.id AND c.revoked=0 AND c.expires>?2) photographers`:'0 guests,0 photographers'}
    FROM albums a WHERE a.owner=?1 AND (${albumShared}) ORDER BY a.title COLLATE NOCASE,a.id LIMIT ${LIMIT}`,[actor.id,now]);
  const entryTargets=[
    'SELECT entry_id id FROM recipient_shares WHERE owner=?1 AND entry_id IS NOT NULL AND (expires_at IS NULL OR expires_at>?2)',
    'SELECT entry_id FROM shares WHERE owner=?1 AND entry_id IS NOT NULL AND (expires=0 OR expires>?2)',
    ...(hosted?['SELECT entry_id FROM folder_guest_invites WHERE owner=?1 AND (accepted_at IS NULL OR access_expires>?2)']:[]),
  ].join(' UNION ');
  const entries=await db.all(`WITH targets AS (${entryTargets})
    SELECT e.id,e.name,e.kind,e.parent,
      (SELECT COUNT(*) FROM recipient_shares r JOIN users u ON u.id=r.recipient WHERE r.entry_id=e.id AND (r.expires_at IS NULL OR r.expires_at>?2)) accounts,
      (SELECT COUNT(*) FROM shares s WHERE s.entry_id=e.id AND (s.expires=0 OR s.expires>?2)) links,
      ${hosted?'(SELECT COUNT(*) FROM folder_guest_invites i WHERE i.entry_id=e.id AND (i.accepted_at IS NULL OR i.access_expires>?2)) guests':'0 guests'}
    FROM targets t JOIN entries e ON e.id=t.id AND e.owner=?1 AND e.deleted_at IS NULL ORDER BY e.name COLLATE NOCASE,e.id LIMIT ${LIMIT}`,[actor.id,now]);
  const count=(value:unknown)=>Number(value)||0;
  return {items:[
    ...albums.map((row:Row)=>({type:'album' as const,id:row.id,name:row.name,hidden:!!row.hidden,parent:null,household:count(row.household),accounts:count(row.accounts),guests:count(row.guests),links:count(row.links),albumLink:!!row.album_link,requests:count(row.requests),addPhotosUntil:row.add_photos_until??null,photographers:count(row.photographers)})),
    ...entries.map((row:Row)=>({type:row.kind==='folder'?'folder' as const:'file' as const,id:row.id,name:row.name,hidden:false,parent:row.parent??null,household:0,accounts:count(row.accounts),guests:count(row.guests),links:count(row.links),albumLink:false,requests:0,addPhotosUntil:null,photographers:0})),
  ]};
}
