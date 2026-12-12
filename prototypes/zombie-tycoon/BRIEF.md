QUESTION:   Does "kill zombies for cash, then step on glowing pads to build passive machines" make a
            fun loop - i.e. does the player feel the shift from hand-earned cash (waves 1-3) to
            automation (wave 6+) and still want to keep shooting the high-bounty zombies?
CORE VERB:  Stand on a glowing pad with enough cash to build something (and shoot/collect cash to afford it).
THROWAWAY:  yes - one HTML file, greybox shapes, no art, one debug beep. Not imported by anything.
TIMEBOX:    one sitting; the build stops at the playable loop below.
KEEP IF:    a fresh player steps on the first pad unprompted within ~30 s, buys at least 3 pads in a
            5 min run, replays after dying/winning, and the debug HUD shows manual income dropping
            from ~80 % (waves 1-3) to under ~50 % by wave 6.
KILL IF:    pads feel like a menu with extra walking (player ignores them or idles on the press),
            or passive income makes shooting pointless before wave 6, or a run is solved by buying
            everything in the same order every time.
RETUNE IF:  one number is clearly off - all of them are named constants in `T`, `KIND` and `PADS`.
RESULT:     (pending human playtest). Scripted-bot pre-check, 3 runs per setting (bot kills, grabs cash, buys the
            cheapest pad it can afford; it is a dumb player, so read the shape not the numbers):
              - First build: press at ~40-80 s, kitchen ~80-110 s, 4 gates by ~wave 4, foundry ~wave 5, bio ~wave 6-7.
              - Manual share of income: ~70 % wave 2, 45-65 % waves 3-4, 20-75 % waves 5-7, ~0-3 % from wave 8-9
                (bio-processor + refinery pay everything) -> the "hand-earned to automated" shift happens, but late.
              - KILL-signal seen at first: with turrets at 14 dmg an idle player in HQ cleared wave 10 (boss included),
                so shooting was pointless. Retuned: TURRET_DMG 8, TESLA_DMG 25, boss 4000 hp -> the bot now dies at
                waves 4 / 7 / 10 on different runs, so defence has to be played, not just bought.
              - Idle player (no shooting) dies in wave 1: gates alone do not carry it.
            Open question for the human: is the first 2 minutes (5 walkers, $50 press) too slow? Tune
            T.PREP_FIRST, KIND.walker.val and PADS[0].cost.

SCOPE (from the design message): 5 HQ pads (press $50, kitchen $100, 4 gate barricades $75, foundry
$220, bio-processor $400), 4 district claim pads ($500 / $750 / $1,000 / $1,500) each unlocking one
machine, helicopter $5,000 to win or enter Endless 2x, machines that go offline when a zombie wrecks
them until a $25 repair pad is used, 4 zombie kinds + a wave-10 boss, blackout waves 6-8.
