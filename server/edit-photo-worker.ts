import {renderPhoto} from '../media-container/render-photo';
const [, ,source,destination]=process.argv;
await Bun.write(destination,await renderPhoto(source,await Bun.stdin.json()));
