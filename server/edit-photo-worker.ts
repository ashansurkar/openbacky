import {rename} from 'node:fs/promises';
import {dirname} from 'node:path';
import {renderPhoto} from '../media-container/render-photo';
import {rawEditSource} from '../media-container/raw';
// Arguments: the original, the output file in a private directory, and what to make: 'photo' renders a JPEG or PNG
// with the recipe on stdin, 'raw' renders a camera RAW the same way, and 'raw-source' writes the picture the editor
// works on for a camera RAW.
const [, ,source,destination,kind]=process.argv;
const picture=kind==='raw'||kind==='raw-source'?(await rawEditSource(source,dirname(destination))).file:source;
if(kind==='raw-source')await rename(picture,destination);
else await Bun.write(destination,await renderPhoto(picture,await Bun.stdin.json()));
