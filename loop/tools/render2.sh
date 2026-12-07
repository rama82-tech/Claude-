#!/bin/bash
# two 240 fps passes, the second shifted half a sub-frame => 8 shutter samples per output frame
set -e
cd /home/user/Claude-/loop
npx hyperframes render --fps 240 --quality standard --workers 4 -o build/A_240.mp4 > build/A.log 2>&1
rm -rf /tmp/loopB && mkdir -p /tmp/loopB && cp -r index.html scenes.js engine.js cues.js assets lib package.json /tmp/loopB/ && ln -s /home/user/Claude-/loop/node_modules /tmp/loopB/node_modules
sed -i 's#<script src="cues.js"></script>#<script>window.__TOFF=1/480;</script><script src="cues.js"></script>#' /tmp/loopB/index.html
(cd /tmp/loopB && npx hyperframes render --fps 240 --quality standard --workers 4 -o /home/user/Claude-/loop/build/B_240.mp4 > /home/user/Claude-/loop/build/B.log 2>&1)
touch build/render2.done
