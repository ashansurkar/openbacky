import {Composition, Still} from 'remotion';
import {Hero} from './Hero';
import {fps, hero, totalSeconds} from './hero-scenes';
import {Families, familiesSeconds} from './Families';
import {FamiliesVertical} from './FamiliesVertical';
import {StatusSendLink} from './Status';
import {CarouselAlbum, CarouselCover, CarouselGrandparents, CarouselStory, ReelCover, YouTubeBanner, YouTubeThumbnail} from './Stills';
import {albumSeconds, cardSeconds, restoreSeconds, ShortHolidayAlbum, ShortNewYearCard, ShortRestore} from './Shorts';
import {RedditDemo, redditSeconds} from './RedditDemo';

// "Hero" is the current film (Two families. One album.); "HeroVertical" is its 9:16 cut;
// "HeroClean" has no captions or sound, for the website loop. "HeroV1" is the first silent cut.
const length = Math.round(familiesSeconds * fps);
export const Root = () => (
  <>
    <Composition id="Hero" component={Families} width={1920} height={1080} fps={fps} durationInFrames={length} />
    <Composition id="HeroVertical" component={FamiliesVertical} width={1080} height={1920} fps={fps} durationInFrames={length} />
    <Composition id="HeroClean" component={Families} defaultProps={{captions: false, audio: false}} width={1920} height={1080} fps={fps} durationInFrames={length} />
    <Still id="YouTubeThumbnail" component={YouTubeThumbnail} width={1280} height={720} />
    <Still id="YouTubeBanner" component={YouTubeBanner} width={2560} height={1440} />
    <Still id="CarouselCover" component={CarouselCover} width={1080} height={1350} />
    <Still id="CarouselAlbum" component={CarouselAlbum} width={1080} height={1350} />
    <Still id="CarouselGrandparents" component={CarouselGrandparents} width={1080} height={1350} />
    <Still id="CarouselStory" component={CarouselStory} width={1080} height={1350} />
    <Still id="ReelCover" component={ReelCover} width={1080} height={1920} />
    <Still id="StatusSendLink" component={StatusSendLink} width={1080} height={1920} />
    <Composition id="RedditDemo" component={RedditDemo} width={1080} height={1350} fps={fps} durationInFrames={Math.round(redditSeconds * fps)} />
    <Composition id="ShortRestore" component={ShortRestore} width={1080} height={1920} fps={fps} durationInFrames={restoreSeconds * fps} />
    <Composition id="ShortHolidayAlbum" component={ShortHolidayAlbum} width={1080} height={1920} fps={fps} durationInFrames={albumSeconds * fps} />
    <Composition id="ShortNewYearCard" component={ShortNewYearCard} width={1080} height={1920} fps={fps} durationInFrames={cardSeconds * fps} />
    <Composition id="HeroV1" component={Hero} width={1920} height={1080} fps={fps} durationInFrames={Math.round(totalSeconds(hero) * fps)} />
  </>
);
