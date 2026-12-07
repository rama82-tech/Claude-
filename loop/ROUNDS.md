# Loop launch film — critique rounds

Final file: `Loop-launch-final.mp4` — 1920x1080, 60 fps, 1200 frames, exactly 20.000 s, H.264 + AAC stereo 48 kHz (−15.8 LUFS, true peak −1.2 dBFS). Audio is in the file and sits 0.0 ms off the synthesized track (AAC priming compensated).

Round 1 (first full render)
- Weak: counter and timer digits ghosted in blended frames; blend window straddled frame boundaries; caret morph made a bracket artifact; sparse frame 0; busy window-to-cards moment; cards clipped at the right edge; Resurface card text small, pill collided with the ring, long empty gap before the headline; logo glow banded; logo ring slot cramped.
- Changed: all discrete text snaps to frame boundaries; blend window = one output frame exactly (n%4==3); beats retimed (headline lands on beat 22, card lands on beat 24, chip/pill on 14.5/15.0); cards pulled in from the edges; ring r 370 and card scaled up; film grain (overlay noise, per-frame offset) to kill banding.

Round 2
- Weak: caret morph still crossed the sidebar; leftover "Ask Maya" row lingered over the Churn card; flying cards were empty boxes covering the hero; Resurface card was mostly empty space; audio peak −0.9 dBTP.
- Changed: new caret morph (line retracts to the caret column, turns a corner, drops into the page); row fades out early; cards stay compact while flying and grow/show text on landing; Resurface card shortened and scaled up; audio peak target lowered.

Round 3
- Weak: Connect cards crowded the headline; the red line cut through card text and the "D" of Deck checklist; logo ring slot/gaps uneven.
- Changed: cards lowered; line anchors moved outside the card edges and the via-point left of both cards; ring slot and ring radius tuned against the neighbouring letters.

Round 4
- Weak: motion blur showed 3 discrete ghost copies on fast line moves (13 s ring form, 17 s flood); first frame nearly empty.
- Changed: second 240 fps pass shifted half a sub-frame, interleaved to 480 fps, 8 shutter samples per frame (weights 1 2 3 4 4 3 2 1); first four hook fragments now present on frame 0.

Round 5 (final full critique at half-second steps + full-resolution spot checks)
- Nothing left that reads as a defect. Accepted, intentional nits: the caret's vertical drop briefly crosses the tiny "NEW NOTE" label for ~3 frames; the ring-forming frame at 13 s shows the line curling into the loop (it is the line drawing the circle).
