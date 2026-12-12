extends Node
## Sound effects synthesised at start-up (no audio files): gunshot, dry fire, reload, flesh hit,
## shove, player hurt and zombie groans. play() is 2D, play_at() is positional.

const RATE := 22050

var streams := {}
var _pool_3d: Array[AudioStreamPlayer3D] = []
var _pool_2d: Array[AudioStreamPlayer] = []
var _rng := RandomNumberGenerator.new()


func _ready() -> void:
	name = "Sfx"
	process_mode = Node.PROCESS_MODE_ALWAYS
	_rng.seed = 77
	streams.shot = _make(0.45, _shot)
	streams.click = _make(0.06, _click)
	streams.reload = _make(0.5, _reload)
	streams.hit = _make(0.16, _hit)
	streams.shove = _make(0.25, _shove)
	streams.hurt = _make(0.3, _hurt)
	streams.siren = _make(1.8, _siren)
	streams.cash = _make(0.22, _cash)
	streams.spit = _make(0.35, _spit)
	streams.build = _make(0.5, _build)
	streams.groan = [_make(1.3, _groan.bind(0.0)), _make(1.1, _groan.bind(1.0)), _make(1.5, _groan.bind(2.0))]
	for i in 6:
		var p := AudioStreamPlayer.new(); add_child(p); _pool_2d.append(p)
	for i in 10:
		var p := AudioStreamPlayer3D.new(); p.unit_size = 6.0; p.max_distance = 40.0; add_child(p); _pool_3d.append(p)


func play(id: String, volume_db := 0.0, pitch := 1.0) -> void:
	for p in _pool_2d:
		if not p.playing:
			p.stream = _pick(id); p.volume_db = volume_db; p.pitch_scale = pitch * _rng.randf_range(0.95, 1.05); p.play()
			return


func play_at(id: String, pos: Vector3, volume_db := 0.0) -> void:
	for p in _pool_3d:
		if not p.playing:
			p.stream = _pick(id); p.volume_db = volume_db; p.pitch_scale = _rng.randf_range(0.85, 1.12)
			p.global_position = pos; p.play()
			return


func _pick(id: String) -> AudioStream:
	var s = streams[id]
	return s[_rng.randi() % s.size()] if s is Array else s


func _make(seconds: float, gen: Callable) -> AudioStreamWAV:
	var n := int(seconds * RATE)
	var data := PackedByteArray(); data.resize(n * 2)
	var state := {"lp": 0.0, "lp2": 0.0, "ph": 0.0}
	for i in n:
		var v: float = clampf(gen.call(float(i) / RATE, state), -1.0, 1.0)
		data.encode_s16(i * 2, int(v * 32000.0))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS; w.mix_rate = RATE; w.stereo = false
	w.data = data
	return w


func _noise() -> float:
	return _rng.randf_range(-1.0, 1.0)


func _shot(t: float, s: Dictionary) -> float:
	var crack := _noise() * exp(-t * 60.0)
	s.lp += (_noise() - s.lp) * 0.08           # low boom
	var boom: float = s.lp * exp(-t * 9.0) * 3.5 + sin(TAU * 55.0 * t) * exp(-t * 14.0) * 0.6
	return (crack * 0.9 + boom) * 0.9


func _click(t: float, _s: Dictionary) -> float:
	return (_noise() * 0.5 + sin(TAU * 2400.0 * t)) * exp(-t * 120.0) * 0.6


func _reload(t: float, _s: Dictionary) -> float:
	var v := 0.0
	for c in [0.02, 0.22, 0.38]:      # mag out, mag in, slide
		if t > c:
			v += (_noise() * 0.6 + sin(TAU * 1800.0 * (t - c))) * exp(-(t - c) * 70.0)
	return v * 0.5


func _hit(t: float, s: Dictionary) -> float:
	s.lp += (_noise() - s.lp) * 0.15
	return (s.lp * 3.0 + sin(TAU * 90.0 * t) * 0.5) * exp(-t * 28.0)


func _shove(t: float, s: Dictionary) -> float:
	s.lp += (_noise() - s.lp) * (0.05 + t * 0.4)
	return s.lp * 2.5 * sin(PI * t / 0.25)


func _hurt(t: float, s: Dictionary) -> float:
	var f := 160.0 - t * 120.0
	s.ph += TAU * f / RATE
	return (sin(s.ph) + 0.4 * sin(s.ph * 2.0) + _noise() * 0.15) * sin(PI * t / 0.3) * 0.5


func _groan(t: float, s: Dictionary, kind: float) -> float:
	var dur := 1.3 - kind * 0.1
	var f := 70.0 + kind * 12.0 + 18.0 * sin(t * (3.0 + kind)) + 10.0 * sin(t * 11.0)
	s.ph += TAU * f / RATE
	var voice: float = sin(s.ph) + 0.6 * sin(s.ph * 2.0) + 0.4 * sin(s.ph * 3.0 + 0.3) + _noise() * 0.5
	s.lp += (voice - s.lp) * 0.12                # throaty low-pass
	var env := clampf(t / 0.2, 0.0, 1.0) * clampf((dur - t) / 0.4, 0.0, 1.0)
	return s.lp * env * 0.55


## Wave siren: a rising-and-falling wail.
func _siren(t: float, s: Dictionary) -> float:
	var f: float = 380.0 + 260.0 * sin(TAU * t / 0.9)
	s.ph += TAU * f / RATE
	var env: float = clampf(t / 0.15, 0.0, 1.0) * clampf((1.8 - t) / 0.5, 0.0, 1.0)
	return (sin(s.ph) + 0.35 * sin(s.ph * 2.0)) * env * 0.4


## Cash pick-up: two quick bright blips.
func _cash(t: float, _s: Dictionary) -> float:
	var f: float = 1320.0 if t < 0.08 else 1760.0
	var local: float = t if t < 0.08 else t - 0.08
	return sin(TAU * f * t) * exp(-local * 22.0) * 0.5


## Acid spat or splashing: a wet squelch.
func _spit(t: float, s: Dictionary) -> float:
	s.lp += (_noise() - s.lp) * 0.25
	var bubble: float = sin(TAU * (260.0 + 500.0 * t) * t) * 0.5
	return (s.lp * 2.0 + bubble) * exp(-t * 11.0)


## Hammering a barricade together: three wooden thuds.
func _build(t: float, s: Dictionary) -> float:
	var v: float = 0.0
	for c in [0.0, 0.16, 0.32]:
		if t > c:
			var local: float = t - c
			s.lp += (_noise() - s.lp) * 0.3
			v += (s.lp * 1.5 + sin(TAU * 140.0 * local)) * exp(-local * 38.0)
	return v * 0.55
