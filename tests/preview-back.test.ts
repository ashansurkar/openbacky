import {describe, expect, test} from 'bun:test';
import {dismissPreviewBack, registerPreviewBack} from '../src/lib/preview-back';

describe('phone back closes the open preview', () => {
  test('closes the newest preview and leaves older ones open', () => {
    const closed: string[] = [];
    let removeAlbum = () => {};
    removeAlbum = registerPreviewBack(() => { closed.push('album'); removeAlbum(); });
    const removeSlideshow = registerPreviewBack(() => {
      closed.push('slideshow');
      removeSlideshow();
    });
    try {
      expect(dismissPreviewBack()).toBe(true);
      expect(closed).toEqual(['slideshow']);
      expect(dismissPreviewBack()).toBe(true);
      expect(closed).toEqual(['slideshow', 'album']);
      expect(dismissPreviewBack()).toBe(false);
    } finally {
      removeAlbum();
      removeSlideshow();
    }
  });

  test('a preview that stays open, such as stopping a slideshow, handles the next back press too', () => {
    let presenting = true;
    const closed: string[] = [];
    const remove = registerPreviewBack(() => {
      if (presenting) presenting = false;
      else { closed.push('preview'); remove(); }
    });
    try {
      expect(dismissPreviewBack()).toBe(true);
      expect(presenting).toBe(false);
      expect(closed).toEqual([]);
      expect(dismissPreviewBack()).toBe(true);
      expect(closed).toEqual(['preview']);
      expect(dismissPreviewBack()).toBe(false);
    } finally {
      remove();
    }
  });
});
