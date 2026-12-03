import {test,expect} from 'bun:test';
import {safeInboxSummary,inboxPushText} from '../src/lib/notification-copy';
import {inboxDay,inboxRelative,inboxExact} from '../src/lib/inbox-time';
test('push summaries allow only event categories and bounded counts, never private text',()=>{
 expect(safeInboxSummary({kind:'contribution',count:20,media:'photos',title:'private-album'} as any)).toEqual({kind:'contribution',count:'20',media:'photos'});
 expect(inboxPushText({kind:'contribution',count:20,media:'photos'})).toBe('20 new photos in shared content.');
 expect(inboxPushText({kind:'contribution',count:1,media:'videos'})).toBe('1 new video in shared content.');
 expect(inboxPushText({kind:'private-share'})).toBe('New content was shared with you.');
 expect(safeInboxSummary({kind:'private-title',count:20})).toBeNull();
 for(const count of [-1,0,10001,NaN,'secret'])expect(inboxPushText({kind:'contribution',count,media:'private-title'})).toBe('New items were added to shared content.');
 expect(inboxPushText()).toBe('New sharing or album activity. Open Inbox for details.');
});
test('Inbox dates use local calendar boundaries and relative time never goes negative',()=>{
 const now=new Date(2026,9,13,0,5).getTime(),yesterday=new Date(2026,9,12,23,55).getTime();
 expect(inboxDay(now,now)).toBe('Today');expect(inboxDay(yesterday,now)).toBe('Yesterday');expect(inboxRelative(yesterday,now)).toBe('10 min ago');
 expect(inboxRelative(now+60000,now)).toBe('Just now');expect(inboxRelative(now-3*3600000,now)).toBe('3 hr ago');
 expect(inboxExact(now)).toContain('2026');expect(inboxExact(now)).toMatch(/\d.*:\d{2}/);
});

test('contribution destinations and access events use fixed safe copy',()=>{
 expect(inboxPushText({kind:'contribution',count:1,target:'folder'})).toBe('1 new item in a shared folder.');
 expect(inboxPushText({kind:'contribution',count:2,media:'photos',target:'album'})).toBe('2 new photos in a shared album.');
 expect(inboxPushText({kind:'contribution',target:'secret-name'})).toBe('New items were added to shared content.');
 expect(inboxPushText({kind:'album-shared'})).toBe('An album was shared with you.');
 expect(inboxPushText({kind:'share-access'})).toBe('Your shared-folder permissions changed.');
 expect(safeInboxSummary({kind:'album-shared',target:'folder',count:20,media:'photos'})).toEqual({kind:'album-shared'});
});
