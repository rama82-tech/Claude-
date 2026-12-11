// usage: node slim-textures.mjs <source dir> <out dir>   (resizes the ground, wall and floor textures)
import sharp from 'sharp';
const [,, src, out] = process.argv;
const jobs = [['grasslight-big.jpg', 1024, 1024], ['brick_diffuse.jpg', 512, 512], ['hardwood2_diffuse.jpg', 1024, 512]];
for (const [f, w, h] of jobs) {
  await sharp(`${src}/${f}`).resize(w, h).jpeg({ quality: 78, mozjpeg: true }).toFile(`${out}/${f}`);
  console.log(f, `-> ${w}x${h}`);
}
